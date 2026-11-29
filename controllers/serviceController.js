const { ObjectId } = require("mongodb");
const { getDB } = require("../config/db");

//View all services (with filtering by category or search).
const getAllServices = async (req, res) => {
  try {
    const servicesCollection = getDB().collection("services");
    const { category, search } = req.query;

    const filter = {};
    if (category && category !== "All") {
      filter.category = category;
    }
    if (search && search.trim()) {
      filter.title = { $regex: search.trim(), $options: "i" };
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

//View details of a specific service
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

// Create a new service (Vendor or Admin only).
const createService = async (req, res) => {
  try {
    const { title, category, description, price, location, image } = req.body;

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

    const now = new Date();
    const newService = {
      title: title.trim(),
      category: category.trim(),
      description: (description || "").trim(),
      price: numericPrice,
      location: (location || "").trim(),
      image: image || "",
      vendorId: req.user._id,
      vendorEmail: req.user.email,
      vendorName: req.user.businessName || req.user.name,
      createdAt: now,
      updatedAt: now,
    };

    const servicesCollection = getDB().collection("services");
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

//Updating your own service.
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

    const isOwner = service.vendorId.toString() === req.user._id.toString();
    const isAdmin = req.user.role === "Admin";
    if (!isOwner && !isAdmin) {
      return res.status(403).json({
        success: false,
        message: "Forbidden: You can only update your own service",
      });
    }

    const { title, category, description, price, location, image } = req.body;
    const updateFields = { updatedAt: new Date() };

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

// নিজের সার্ভিস ডিলিট করা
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

    const isOwner = service.vendorId.toString() === req.user._id.toString();
    const isAdmin = req.user.role === "Admin";
    if (!isOwner && !isAdmin) {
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
  deleteService,
};