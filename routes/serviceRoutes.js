const express = require("express");
const {
  getAllServices,
  getServiceById,
  createService,
  updateService,
  deleteService,
} = require("../controllers/serviceController");
const { protect, authorizeRoles } = require("../middleware/authMiddleware");

const router = express.Router();

router.get("/", getAllServices);
router.get("/:id", getServiceById);

router.post("/", protect, authorizeRoles("Vendor", "Admin"), createService);
router.patch("/:id", protect, authorizeRoles("Vendor", "Admin"), updateService);
router.delete("/:id", protect, authorizeRoles("Vendor", "Admin"), deleteService);

module.exports = router;