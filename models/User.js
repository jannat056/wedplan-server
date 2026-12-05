const { ObjectId } = require("mongodb");
const { getDB } = require("../config/db");

const ALLOWED_ROLES = ["Customer", "Vendor", "Admin"];

function getUsersCollection() {
  return getDB().collection("users");
}

function normalizeUserDoc(doc) {
  if (!doc) return null;
  return {
    ...doc,
    role: ALLOWED_ROLES.includes(doc.role) ? doc.role : "Customer",
    isBlocked: Boolean(doc.isBlocked),
    image: doc.image || "",
    businessName: doc.businessName || "",
  };
}

const User = {
  async findOne(query = {}) {
    const filter = { ...query };
    if (typeof filter.email === "string") {
      filter.email = filter.email.toLowerCase().trim();
    }
    if (filter._id && typeof filter._id === "string" && ObjectId.isValid(filter._id)) {
      filter._id = new ObjectId(filter._id);
    }

    const doc = await getUsersCollection().findOne(filter);
    return normalizeUserDoc(doc);
  },

  async findById(id) {
    if (!id || !ObjectId.isValid(id)) return null;
    const doc = await getUsersCollection().findOne({ _id: new ObjectId(id) });
    return normalizeUserDoc(doc);
  },

  async create(data) {
    const now = new Date();
    const role = ALLOWED_ROLES.includes(data.role) ? data.role : "Customer";
    const doc = {
      name: String(data.name || "").trim(),
      email: String(data.email || "").toLowerCase().trim(),
      image: data.image || "",
      role,
      businessName: role === "Vendor" ? String(data.businessName || "").trim() : "",
      isBlocked: Boolean(data.isBlocked),
      createdAt: now,
      updatedAt: now,
    };

    const result = await getUsersCollection().insertOne(doc);
    return normalizeUserDoc({ _id: result.insertedId, ...doc });
  },

  async saveDoc(userObj) {
    if (!userObj || !userObj._id) return null;
    const id = typeof userObj._id === "string" ? new ObjectId(userObj._id) : userObj._id;
    const now = new Date();
    const role = ALLOWED_ROLES.includes(userObj.role) ? userObj.role : "Customer";

    const updateFields = {
      name: String(userObj.name || "").trim(),
      email: String(userObj.email || "").toLowerCase().trim(),
      image: userObj.image || "",
      role,
      businessName: role === "Vendor" ? String(userObj.businessName || "").trim() : "",
      isBlocked: Boolean(userObj.isBlocked),
      updatedAt: now,
    };

    await getUsersCollection().updateOne({ _id: id }, { $set: updateFields });
    return normalizeUserDoc({ ...userObj, _id: id, ...updateFields });
  },
};

module.exports = User;