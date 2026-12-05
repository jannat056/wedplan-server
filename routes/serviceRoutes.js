const express = require("express");
const {
  getAllServices,
  getServiceById,
  createService,
  updateService,
  moderateService,
  deleteService,
} = require("../controllers/serviceController");
const { protect, authorizeRoles } = require("../middleware/authMiddleware");

const router = express.Router();

router.get("/", getAllServices);
router.get("/:id", getServiceById);

router.post("/", protect, authorizeRoles("Vendor", "Admin"), createService);
router.patch("/:id", protect, authorizeRoles("Vendor", "Admin"), updateService);
router.patch(
  "/:id/moderate",
  protect,
  authorizeRoles("Admin"),
  moderateService
);
router.delete("/:id", protect, authorizeRoles("Vendor", "Admin"), deleteService);

module.exports = router;