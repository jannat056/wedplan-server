const Stripe = require("stripe");
const { ObjectId } = require("mongodb");
const { getDB } = require("../config/db");

function getStripeClient() {
  if (!process.env.STRIPE_SECRET_KEY) {
    throw new Error("STRIPE_SECRET_KEY is not configured");
  }
  return new Stripe(process.env.STRIPE_SECRET_KEY);
}

function isAdminUser(user) {
  return String(user?.role || "").toLowerCase() === "admin";
}

// Create a Stripe Checkout session for a booking
const createCheckoutSession = async (req, res) => {
  try {
    const { bookingId } = req.body;

    if (!bookingId || !ObjectId.isValid(bookingId)) {
      return res.status(400).json({
        success: false,
        message: "Valid bookingId is required",
      });
    }

    const db = getDB();
    const bookingsCollection = db.collection("bookings");
    const booking = await bookingsCollection.findOne({
      _id: new ObjectId(bookingId),
    });

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: "Booking not found",
      });
    }

    const isOwner = booking.customerEmail === req.user.email;
    if (!isOwner && !isAdminUser(req.user)) {
      return res.status(403).json({
        success: false,
        message: "Forbidden: You cannot pay for another user's booking",
      });
    }

    if (booking.paymentStatus === "paid") {
      return res.status(400).json({
        success: false,
        message: "This booking has already been paid",
      });
    }

    const amount = Number(booking.amount) || 0;
    if (amount <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid booking amount",
      });
    }

    const stripe = getStripeClient();
    const clientUrl = (
      process.env.CLIENT_URL || "http://localhost:3000"
    )
      .split(",")[0]
      .trim();

    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      payment_method_types: ["card"],
      customer_email: booking.customerEmail || req.user.email,
      line_items: [
        {
          price_data: {
            currency: "bdt",
            product_data: {
              name: booking.serviceTitle || "WedPlan Service Booking",
            },
            unit_amount: Math.round(amount * 100),
          },
          quantity: 1,
        },
      ],
      metadata: {
        bookingId: booking._id.toString(),
        customerId: req.user._id.toString(),
        customerEmail: req.user.email,
      },
      success_url: `${clientUrl}/bookings?payment=success&bookingId=${booking._id.toString()}`,
      cancel_url: `${clientUrl}/bookings?payment=cancelled&bookingId=${booking._id.toString()}`,
    });

    return res.status(200).json({
      success: true,
      url: session.url,
      sessionId: session.id,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Failed to create Stripe checkout session",
      error: error.message,
    });
  }
};

// Verify Stripe webhook signature and record payment server-side
const handleStripeWebhook = async (req, res) => {
  const sig = req.headers["stripe-signature"];
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

  if (!sig || !webhookSecret) {
    return res.status(400).json({
      success: false,
      message: "Missing Stripe signature or webhook secret",
    });
  }

  let event;
  try {
    const stripe = getStripeClient();
    event = stripe.webhooks.constructEvent(req.body, sig, webhookSecret);
  } catch (err) {
    return res.status(400).json({
      success: false,
      message: `Webhook signature verification failed: ${err.message}`,
    });
  }

  try {
    if (event.type === "checkout.session.completed") {
      const session = event.data.object;
      const bookingId = session.metadata?.bookingId;
      const stripeSessionId = session.id;
      const paymentIntentId =
        typeof session.payment_intent === "string"
          ? session.payment_intent
          : session.payment_intent?.id || stripeSessionId;

      if (bookingId && ObjectId.isValid(bookingId)) {
        const db = getDB();
        const bookingsCollection = db.collection("bookings");
        const paymentsCollection = db.collection("payments");

        const existingPayment = await paymentsCollection.findOne({
          $or: [{ stripeSessionId }, { transactionId: paymentIntentId }],
        });

        if (!existingPayment) {
          const booking = await bookingsCollection.findOne({
            _id: new ObjectId(bookingId),
          });

          if (booking) {
            const now = new Date();
            const paidAmount =
              typeof session.amount_total === "number"
                ? session.amount_total / 100
                : Number(booking.amount) || 0;

            await paymentsCollection.insertOne({
              bookingId: booking._id,
              serviceId: booking.serviceId,
              customerId: booking.customerId,
              customerEmail:
                session.customer_email ||
                session.metadata?.customerEmail ||
                booking.customerEmail,
              method: "Stripe",
              stripeSessionId,
              transactionId: paymentIntentId,
              amount: paidAmount,
              status: "paid",
              createdAt: now,
            });

            await bookingsCollection.updateOne(
              { _id: booking._id },
              {
                $set: {
                  paymentMethod: "Stripe",
                  paymentStatus: "paid",
                  status: "confirmed",
                  transactionId: paymentIntentId,
                  paidAt: now,
                  updatedAt: now,
                },
              }
            );
          }
        }
      }
    }

    return res.status(200).json({ received: true });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Failed to process webhook event",
    });
  }
};

// Block manual/unverified payment submission from client
const submitLocalPayment = async (req, res) => {
  return res.status(403).json({
    success: false,
    message:
      "Manual transaction submission is disabled. Please complete payment via Stripe Checkout.",
  });
};

// View own payment history or all payments for Admin
const getMyPayments = async (req, res) => {
  try {
    const paymentsCollection = getDB().collection("payments");
    const filter = isAdminUser(req.user)
      ? {}
      : { customerEmail: req.user.email };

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
  createCheckoutSession,
  handleStripeWebhook,
  submitLocalPayment,
  getMyPayments,
};