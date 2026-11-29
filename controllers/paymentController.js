const { ObjectId } = require("mongodb");
const { getDB } = require("../config/db");

const ALLOWED_METHODS = ["bKash", "Nagad", "Rocket", "Card", "Bank"];

// Submit a local payment against a booking.
const submitLocalPayment = async (req, res) => {
  try {
    const { bookingId, method, transactionId, senderNumber } = req.body;

    if (!bookingId || !ObjectId.isValid(bookingId)) {
      return res.status(400).json({
        success: false,
        message: "Valid bookingId is required",
      });
    }

    if (!method || !ALLOWED_METHODS.includes(method)) {
      return res.status(400).json({
        success: false,
        message: "Choose bKash, Nagad, Rocket, Card, or Bank",
      });
    }

    if (!transactionId || !transactionId.trim()) {
      return res.status(400).json({
        success: false,
        message: "transactionId is required",
      });
    }

    const db = getDB();
    const bookingsCollection = db.collection("bookings");
    const paymentsCollection = db.collection("payments");

    const booking = await bookingsCollection.findOne({ _id: new ObjectId(bookingId) });
    if (!booking) {
      return res.status(404).json({
        success: false,
        message: "Booking not found",
      });
    }

    const isOwner = booking.customerEmail === req.user.email;
    const isAdmin = req.user.role === "Admin";
    if (!isOwner && !isAdmin) {
      return res.status(403).json({
        success: false,
        message: "Forbidden: Not your booking",
      });
    }

    const cleanTrxId = transactionId.trim();
    const duplicateTrx = await paymentsCollection.findOne({ transactionId: cleanTrxId });
    if (duplicateTrx) {
      return res.status(409).json({
        success: false,
        message: "This transactionId has already been used",
      });
    }

    const now = new Date();
    const paymentDoc = {
      bookingId: booking._id,
      serviceId: booking.serviceId,
      customerId: req.user._id,
      customerEmail: req.user.email,
      method,
      transactionId: cleanTrxId,
      senderNumber: (senderNumber || "").trim(),
      amount: Number(booking.amount) || 0,
      status: "paid",
      createdAt: now,
    };

    const paymentResult = await paymentsCollection.insertOne(paymentDoc);

    await bookingsCollection.updateOne(
      { _id: booking._id },
      {
        $set: {
          paymentMethod: method,
          paymentStatus: "paid",
          status: "confirmed",
          transactionId: cleanTrxId,
          paidAt: now,
          updatedAt: now,
        },
      }
    );

    return res.status(201).json({
      success: true,
      message: `Payment recorded via ${method}`,
      payment: { _id: paymentResult.insertedId, ...paymentDoc },
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Failed to record payment",
      error: error.message,
    });
  }
};

// View your own payment history or the admin's payment history.
const getMyPayments = async (req, res) => {
  try {
    const paymentsCollection = getDB().collection("payments");
    const filter =
      req.user.role === "Admin" ? {} : { customerEmail: req.user.email };

    const payments = await paymentsCollection
      .find(filter)
      .sort({ createdAt: -1 })
      .toArray();

    return res.status(200).json({
      success: true,
      count: payments.length,
      payments,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Failed to fetch payments",
      error: error.message,
    });
  }
};

module.exports = {
  submitLocalPayment,
  getMyPayments,
};