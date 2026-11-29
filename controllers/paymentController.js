const { ObjectId } = require("mongodb");
const Stripe = require("stripe");
const { getDB } = require("../config/db");

const stripe = process.env.STRIPE_SECRET_KEY
  ? new Stripe(process.env.STRIPE_SECRET_KEY)
  : null;

const ensureStripe = (res) => {
  if (!stripe) {
    res.status(500).json({
      success: false,
      message: "Stripe is not configured. Add STRIPE_SECRET_KEY to .env",
    });
    return false;
  }
  return true;
};

// 1. Create a Stripe Checkout Session for a service or booking
const createCheckoutSession = async (req, res) => {
  try {
    if (!ensureStripe(res)) return;

    const { serviceId, bookingId, eventDate, notes } = req.body;
    const db = getDB();
    const servicesCollection = db.collection("services");
    const bookingsCollection = db.collection("bookings");

    let service;
    let booking = null;

    if (bookingId) {
      if (!ObjectId.isValid(bookingId)) {
        return res.status(400).json({ success: false, message: "Invalid booking ID" });
      }
      booking = await bookingsCollection.findOne({ _id: new ObjectId(bookingId) });
      if (!booking) {
        return res.status(404).json({ success: false, message: "Booking not found" });
      }
      if (booking.customerEmail !== req.user.email) {
        return res.status(403).json({ success: false, message: "Forbidden: Not your booking" });
      }
      service = await servicesCollection.findOne({ _id: new ObjectId(booking.serviceId) });
    } else if (serviceId) {
      if (!ObjectId.isValid(serviceId)) {
        return res.status(400).json({ success: false, message: "Invalid service ID" });
      }
      service = await servicesCollection.findOne({ _id: new ObjectId(serviceId) });
    } else {
      return res.status(400).json({
        success: false,
        message: "serviceId or bookingId is required",
      });
    }

    if (!service) {
      return res.status(404).json({ success: false, message: "Service not found" });
    }

    const amount = Number(service.price);
    if (Number.isNaN(amount) || amount <= 0) {
      return res.status(400).json({ success: false, message: "Invalid service price" });
    }

    const now = new Date();

    // If no booking exists, create a pending booking first.
    if (!booking) {
      const newBooking = {
        serviceId: service._id,
        serviceTitle: service.title,
        category: service.category,
        vendorId: service.vendorId,
        vendorEmail: service.vendorEmail,
        customerId: req.user._id,
        customerEmail: req.user.email,
        customerName: req.user.name,
        eventDate: eventDate || "",
        notes: (notes || "").trim(),
        amount,
        status: "pending",
        paymentStatus: "unpaid",
        createdAt: now,
        updatedAt: now,
      };
      const bookingResult = await bookingsCollection.insertOne(newBooking);
      booking = { _id: bookingResult.insertedId, ...newBooking };
    }

    const clientUrl = process.env.CLIENT_URL || "http://localhost:3000";

    const session = await stripe.checkout.sessions.create({
      payment_method_types: ["card"],
      mode: "payment",
      customer_email: req.user.email,
      line_items: [
        {
          price_data: {
            currency: "usd",
            product_data: {
              name: service.title,
              description: service.description || `WedPlan ${service.category} service`,
            },
            unit_amount: Math.round(amount * 100),
          },
          quantity: 1,
        },
      ],
      metadata: {
        bookingId: booking._id.toString(),
        serviceId: service._id.toString(),
        customerEmail: req.user.email,
      },
      success_url: `${clientUrl}/payment/success?session_id={CHECKOUT_SESSION_ID}&bookingId=${booking._id.toString()}`,
      cancel_url: `${clientUrl}/payment/cancel?bookingId=${booking._id.toString()}`,
    });

    await bookingsCollection.updateOne(
      { _id: booking._id },
      {
        $set: {
          stripeSessionId: session.id,
          updatedAt: new Date(),
        },
      }
    );

    return res.status(200).json({
      success: true,
      sessionId: session.id,
      url: session.url,
      bookingId: booking._id,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Failed to create Stripe checkout session",
      error: error.message,
    });
  }
};

// 2. Update the booking and payment status after successful payment (or upon confirmation from the success page).
const confirmPayment = async (req, res) => {
  try {
    if (!ensureStripe(res)) return;

    const { sessionId } = req.body;
    if (!sessionId) {
      return res.status(400).json({ success: false, message: "sessionId is required" });
    }

    const session = await stripe.checkout.sessions.retrieve(sessionId);
    if (session.payment_status !== "paid") {
      return res.status(400).json({
        success: false,
        message: "Payment is not completed yet",
        paymentStatus: session.payment_status,
      });
    }

    const db = getDB();
    const bookingsCollection = db.collection("bookings");
    const paymentsCollection = db.collection("payments");

    const bookingId = session.metadata?.bookingId;
    const now = new Date();

    if (bookingId && ObjectId.isValid(bookingId)) {
      await bookingsCollection.updateOne(
        { _id: new ObjectId(bookingId) },
        {
          $set: {
            status: "confirmed",
            paymentStatus: "paid",
            transactionId: session.payment_intent || session.id,
            paidAt: now,
            updatedAt: now,
          },
        }
      );
    }

    const existingPayment = await paymentsCollection.findOne({ sessionId: session.id });
    if (!existingPayment) {
      await paymentsCollection.insertOne({
        sessionId: session.id,
        transactionId: session.payment_intent || session.id,
        bookingId: bookingId && ObjectId.isValid(bookingId) ? new ObjectId(bookingId) : null,
        serviceId:
          session.metadata?.serviceId && ObjectId.isValid(session.metadata.serviceId)
            ? new ObjectId(session.metadata.serviceId)
            : null,
        customerEmail: session.customer_email || session.metadata?.customerEmail || "",
        amount: (session.amount_total || 0) / 100,
        currency: session.currency || "usd",
        status: "paid",
        createdAt: now,
      });
    }

    return res.status(200).json({
      success: true,
      message: "Payment confirmed and booking updated",
      transactionId: session.payment_intent || session.id,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Failed to confirm payment",
      error: error.message,
    });
  }
};

// ৩. Stripe Webhook হ্যান্ডলার (raw body লাগে)
const handleStripeWebhook = async (req, res) => {
  if (!ensureStripe(res)) return;

  const sig = req.headers["stripe-signature"];
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

  if (!webhookSecret || webhookSecret.startsWith("whsec_your_")) {
    return res.status(400).json({
      success: false,
      message: "Webhook secret is not configured yet",
    });
  }

  let event;
  try {
    event = stripe.webhooks.constructEvent(req.body, sig, webhookSecret);
  } catch (err) {
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  if (event.type === "checkout.session.completed") {
    const session = event.data.object;
    const db = getDB();
    const bookingsCollection = db.collection("bookings");
    const paymentsCollection = db.collection("payments");
    const bookingId = session.metadata?.bookingId;
    const now = new Date();

    if (bookingId && ObjectId.isValid(bookingId)) {
      await bookingsCollection.updateOne(
        { _id: new ObjectId(bookingId) },
        {
          $set: {
            status: "confirmed",
            paymentStatus: "paid",
            transactionId: session.payment_intent || session.id,
            paidAt: now,
            updatedAt: now,
          },
        }
      );
    }

    const existingPayment = await paymentsCollection.findOne({ sessionId: session.id });
    if (!existingPayment) {
      await paymentsCollection.insertOne({
        sessionId: session.id,
        transactionId: session.payment_intent || session.id,
        bookingId: bookingId && ObjectId.isValid(bookingId) ? new ObjectId(bookingId) : null,
        serviceId:
          session.metadata?.serviceId && ObjectId.isValid(session.metadata.serviceId)
            ? new ObjectId(session.metadata.serviceId)
            : null,
        customerEmail: session.customer_email || session.metadata?.customerEmail || "",
        amount: (session.amount_total || 0) / 100,
        currency: session.currency || "usd",
        status: "paid",
        createdAt: now,
      });
    }
  }

  return res.status(200).json({ received: true });
};

module.exports = {
  createCheckoutSession,
  confirmPayment,
  handleStripeWebhook,
};