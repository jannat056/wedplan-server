const express = require("express");
const {
  createCheckoutSession,
  handleStripeWebhook,
  submitLocalPayment,
  getMyPayments,
} = require("../controllers/paymentController");
const { protect } = require("../middleware/authMiddleware");

const router = express.Router();

router.post("/create-checkout-session", protect, createCheckoutSession);
router.post(
  "/webhook",
  express.raw({ type: "application/json" }),
  handleStripeWebhook
);
router.post("/submit", protect, submitLocalPayment);
router.get("/my", protect, getMyPayments);

module.exports = router;