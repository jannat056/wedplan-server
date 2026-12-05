const { ObjectId } = require("mongodb");
const { getDB } = require("../config/db");

const ALLOWED_BOOKING_STATUSES = [
  "pending",
  "confirmed",
  "completed",
  "cancelled",
];

function getRoleLower(user) {
  return String(user?.role || "").toLowerCase();
}

// Create a new booking
const createBooking = async (req, res) => {
  try {
    const { serviceId, eventDate, notes } = req.body;

    if (!serviceId || !ObjectId.isValid(serviceId)) {
      return res.status(400).json({
        success: false,
        message: "Valid serviceId is required",
      });
    }

    const db = getDB();
    const servicesCollection = db.collection("services");
    const bookingsCollection = db.collection("bookings");

    const service = await servicesCollection.findOne({
      _id: new ObjectId(serviceId),
    });

    if (!service) {
      return res.status(404).json({
        success: false,
        message: "Service not found",
      });
    }

    if (service.isActive === false || service.status === "rejected") {
      return res.status(400).json({
        success: false,
        message: "This service is currently unavailable for booking",
      });
    }

    const existingBooking = await bookingsCollection.findOne({
      serviceId: service._id,
      $or: [
        { customerId: new ObjectId(req.user._id) },
        { customerEmail: req.user.email },
      ],
      status: { $in: ["pending", "confirmed"] },
    });

    if (existingBooking) {
      return res.status(409).json({
        success: false,
        message:
          "You already have an active pending or confirmed booking for this service",
      });
    }

    const now = new Date();
    const newBooking = {
      serviceId: service._id,
      serviceTitle: service.title,
      category: service.category,
      vendorId: service.vendorId,
      vendorEmail: service.vendorEmail,
      customerId: new ObjectId(req.user._id),
      customerEmail: req.user.email,
      customerName: req.user.name || req.user.email,
      eventDate: (eventDate || "").trim(),
      notes: (notes || "").trim(),
      amount: Number(service.price) || 0,
      status: "pending",
      paymentStatus: "unpaid",
      paymentMethod: null,
      transactionId: null,
      createdAt: now,
      updatedAt: now,
    };

    const result = await bookingsCollection.insertOne(newBooking);

    return res.status(201).json({
      success: true,
      message: "Booking created successfully",
      booking: { _id: result.insertedId, ...newBooking },
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Failed to create booking",
      error: error.message,
    });
  }
};

// View bookings based on user role
const getBookings = async (req, res) => {
  try {
    const bookingsCollection = getDB().collection("bookings");
    const role = getRoleLower(req.user);
    let filter = {};

    if (role === "admin") {
      filter = {};
    } else if (role === "vendor") {
      filter = { vendorEmail: req.user.email };
    } else {
      filter = { customerEmail: req.user.email };
    }

    const bookings = await bookingsCollection
      .find(filter)
      .sort({ createdAt: -1 })
      .toArray();

    return res.status(200).json({
      success: true,
      count: bookings.length,
      bookings,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Failed to fetch bookings",
      error: error.message,
    });
  }
};

// View details of a specific booking
const getBookingById = async (req, res) => {
  try {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid booking ID",
      });
    }

    const bookingsCollection = getDB().collection("bookings");
    const booking = await bookingsCollection.findOne({
      _id: new ObjectId(id),
    });

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: "Booking not found",
      });
    }

    const isCustomer = booking.customerEmail === req.user.email;
    const isVendor = booking.vendorEmail === req.user.email;
    const isAdmin = getRoleLower(req.user) === "admin";

    if (!isCustomer && !isVendor && !isAdmin) {
      return res.status(403).json({
        success: false,
        message: "Forbidden: You do not have access to this booking",
      });
    }

    return res.status(200).json({
      success: true,
      booking,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Failed to fetch booking details",
      error: error.message,
    });
  }
};

// Update booking status (Vendor, Admin, or Customer cancelling pending booking)
const updateBookingStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid booking ID",
      });
    }

    if (!status || !ALLOWED_BOOKING_STATUSES.includes(status)) {
      return res.status(400).json({
        success: false,
        message:
          "Status must be one of: pending, confirmed, completed, cancelled",
      });
    }

    const bookingsCollection = getDB().collection("bookings");
    const booking = await bookingsCollection.findOne({
      _id: new ObjectId(id),
    });

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: "Booking not found",
      });
    }

    const isVendor = booking.vendorEmail === req.user.email;
    const isAdmin = getRoleLower(req.user) === "admin";
    const isCustomerCancellingOwnPending =
      booking.customerEmail === req.user.email &&
      status === "cancelled" &&
      booking.status === "pending";

    if (!isVendor && !isAdmin && !isCustomerCancellingOwnPending) {
      return res.status(403).json({
        success: false,
        message: "Forbidden: Not allowed to update this booking status",
      });
    }

    await bookingsCollection.updateOne(
      { _id: new ObjectId(id) },
      {
        $set: {
          status,
          updatedAt: new Date(),
        },
      }
    );

    const updatedBooking = await bookingsCollection.findOne({
      _id: new ObjectId(id),
    });

    return res.status(200).json({
      success: true,
      message: `Booking status updated to ${status}`,
      booking: updatedBooking,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Failed to update booking status",
      error: error.message,
    });
  }
};

module.exports = {
  createBooking,
  getBookings,
  getBookingById,
  updateBookingStatus,
};