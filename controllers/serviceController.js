const { ObjectId } = require("mongodb");
const { getDB } = require("../config/db");

const FREE_VENDOR_ACTIVE_SERVICE_LIMIT = 3;

function isAdminUser(user) {
  return String(user?.role || "").toLowerCase() === "admin";
}

function isPremiumVendor(user) {
  return (
    user?.isPremium === true ||
    String(user?.plan || user?.subscriptionPlan || "").toLowerCase() === "premium"
  );
}

// View services (public sees approved & active services; admin can filter all)
const getAllServices = async (req, res) => {
  try {
    const servicesCollection = getDB().collection("services");
    const { category, search, status, all } = req.query;

    const filter = {};

    if (category && category !== "All") {
      filter.category = category;
    }

    if (search && search.trim()) {
      filter.title = { $regex: search.trim(), $options: "i" };
    }

    if (all === "true" && isAdminUser(req.user)) {
      if (status && status !== "all") {
        filter.status = status;
      }
    } else {
      filter.status = "approved";
      filter.isActive = { $ne: false };
    }

    const services = await servicesCollection
      .find(filter)
      .sort({ createdAt: -1 })
      .toArray();

    return res.status(200).json({
      success: true,
      count: services.length,
      services,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Failed to fetch services",
      error: error.message,
    });
  }
};

// View details of a specific service
const getServiceById = async (req, res) => {
  try {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid service ID",
      });
    }

    const servicesCollection = getDB().collection("services");
    const service = await servicesCollection.findOne({ _id: new ObjectId(id) });

    if (!service) {
      return res.status(404).json({
        success: false,
        message: "Service not found",
      });
    }

    return res.status(200).json({
      success: true,
      service,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Failed to fetch service details",
      error: error.message,
    });
  }
};

// Create a new service (Vendor or Admin only; free vendors capped at 3 active services)
const createService = async (req, res) => {
  try {
    const { title, category, description, price, location, image, isActive } =
      req.body;

    if (!title || !category || price === undefined) {
      return res.status(400).json({
        success: false,
        message: "Title, category, and price are required",
      });
    }

    const numericPrice = Number(price);
    if (Number.isNaN(numericPrice) || numericPrice < 0) {
      return res.status(400).json({
        success: false,
        message: "Price must be a valid non-negative number",
      });
    }

    const servicesCollection = getDB().collection("services");
    const activeFlag = isActive === undefined ? true : Boolean(isActive);
    const roleLower = String(req.user.role || "").toLowerCase();

    if (roleLower === "vendor" && activeFlag && !isPremiumVendor(req.user)) {
      const activeCount = await servicesCollection.countDocuments({
        vendorId: new ObjectId(req.user._id),
        isActive: { $ne: false },
        status: { $ne: "rejected" },
      });

      if (activeCount >= FREE_VENDOR_ACTIVE_SERVICE_LIMIT) {
        return res.status(403).json({
          success: false,
          code: "FREE_TIER_SERVICE_LIMIT_REACHED",
          message: `Free-tier vendors can have at most ${FREE_VENDOR_ACTIVE_SERVICE_LIMIT} active services. Upgrade to Premium for more.`,
        });
      }
    }

    const now = new Date();
    const initialStatus = isAdminUser(req.user) ? "approved" : "pending";

    const newService = {
      title: title.trim(),
      category: category.trim(),
      description: (description || "").trim(),
      price: numericPrice,
      location: (location || "").trim(),
      image: image || "",
      status: initialStatus,
      isActive: activeFlag,
      vendorId: new ObjectId(req.user._id),
      vendorEmail: req.user.email,
      vendorName: req.user.businessName || req.user.name,
      createdAt: now,
      updatedAt: now,
    };

    const result = await servicesCollection.insertOne(newService);

    return res.status(201).json({
      success: true,
      message: "Service created successfully",
      service: { _id: result.insertedId, ...newService },
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Failed to create service",
      error: error.message,
    });
  }
};

// Update your own service (or any service if Admin)
const updateService = async (req, res) => {
  try {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid service ID",
      });
    }

    const servicesCollection = getDB().collection("services");
    const service = await servicesCollection.findOne({ _id: new ObjectId(id) });

    if (!service) {
      return res.status(404).json({
        success: false,
        message: "Service not found",
      });
    }

    const isOwner = service.vendorId?.toString() === req.user._id.toString();
    const admin = isAdminUser(req.user);
    if (!isOwner && !admin) {
      return res.status(403).json({
        success: false,
        message: "Forbidden: You can only update your own service",
      });
    }

    const { title, category, description, price, location, image, isActive, status } =
      req.body;
    const updateFields = { updatedAt: new Date() };

    if (isActive !== undefined) {
      const nextActive = Boolean(isActive);
      const ownerIsFreeVendor =
        String(req.user.role || "").toLowerCase() === "vendor" &&
        isOwner &&
        !isPremiumVendor(req.user);

      if (nextActive && service.isActive === false && ownerIsFreeVendor) {
        const activeCount = await servicesCollection.countDocuments({
          _id: { $ne: new ObjectId(id) },
          vendorId: new ObjectId(req.user._id),
          isActive: { $ne: false },
          status: { $ne: "rejected" },
        });

        if (activeCount >= FREE_VENDOR_ACTIVE_SERVICE_LIMIT) {
          return res.status(403).json({
            success: false,
            code: "FREE_TIER_SERVICE_LIMIT_REACHED",
            message: `Free-tier vendors can have at most ${FREE_VENDOR_ACTIVE_SERVICE_LIMIT} active services. Upgrade to Premium for more.`,
          });
        }
      }

      updateFields.isActive = nextActive;
    }

    if (status !== undefined) {
      if (!admin) {
        return res.status(403).json({
          success: false,
          message: "Forbidden: Only Admin can update service approval status",
        });
      }
      if (!["pending", "approved", "rejected"].includes(status)) {
        return res.status(400).json({
          success: false,
          message: "Invalid status value",
        });
      }
      updateFields.status = status;
    }

    if (title !== undefined) updateFields.title = title.trim();
    if (category !== undefined) updateFields.category = category.trim();
    if (description !== undefined) updateFields.description = description.trim();
    if (location !== undefined) updateFields.location = location.trim();
    if (image !== undefined) updateFields.image = image;
    if (price !== undefined) {
      const numericPrice = Number(price);
      if (Number.isNaN(numericPrice) || numericPrice < 0) {
        return res.status(400).json({
          success: false,
          message: "Price must be a valid non-negative number",
        });
      }
      updateFields.price = numericPrice;
    }

    await servicesCollection.updateOne(
      { _id: new ObjectId(id) },
      { $set: updateFields }
    );

    const updatedService = await servicesCollection.findOne({
      _id: new ObjectId(id),
    });

    return res.status(200).json({
      success: true,
      message: "Service updated successfully",
      service: updatedService,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Failed to update service",
      error: error.message,
    });
  }
};

// Admin moderation endpoint to approve or reject a service
const moderateService = async (req, res) => {
  try {
    if (!isAdminUser(req.user)) {
      return res.status(403).json({
        success: false,
        message: "Forbidden: Admin access required",
      });
    }

    const { id } = req.params;
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid service ID",
      });
    }

    const { status } = req.body;
    if (!["approved", "rejected"].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Status must be 'approved' or 'rejected'",
      });
    }

    const servicesCollection = getDB().collection("services");
    const result = await servicesCollection.findOneAndUpdate(
      { _id: new ObjectId(id) },
      { $set: { status, updatedAt: new Date() } },
      { returnDocument: "after" }
    );

    if (!result) {
      return res.status(404).json({
        success: false,
        message: "Service not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: `Service ${status} successfully`,
      service: result,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Failed to moderate service",
      error: error.message,
    });
  }
};

// Delete your own service (or any service if Admin)
const deleteService = async (req, res) => {
  try {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid service ID",
      });
    }

    const servicesCollection = getDB().collection("services");
    const service = await servicesCollection.findOne({ _id: new ObjectId(id) });

    if (!service) {
      return res.status(404).json({
        success: false,
        message: "Service not found",
      });
    }

    const isOwner = service.vendorId?.toString() === req.user._id.toString();
    const admin = isAdminUser(req.user);
    if (!isOwner && !admin) {
      return res.status(403).json({
        success: false,
        message: "Forbidden: You can only delete your own service",
      });
    }

    await servicesCollection.deleteOne({ _id: new ObjectId(id) });

    return res.status(200).json({
      success: true,
      message: "Service deleted successfully",
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Failed to delete service",
      error: error.message,
    });
  }
};

module.exports = {
  getAllServices,
  getServiceById,
  createService,
  updateService,
  moderateService,
  deleteService,
};