const router = require("express").Router();
const Classroom = require("../models/Classroom");
const verifyToken = require("../middleware/verifyToken");
const validateObjectId = require("../middleware/validateObjectId");
const isAdmin = require("../middleware/isAdmin");

const FIELDS = ["name", "building", "floor", "capacity", "equipment", "status", "image", "description"];
const EQUIPMENT = ["projector", "computers", "whiteboard", "ac", "smartBoard"];

const pickFields = (body = {}) =>
  Object.fromEntries(FIELDS.filter((oneField) => body[oneField] !== undefined).map((oneField) => [oneField, body[oneField]]));

const notFound = (res) => res.status(404).json({ message: "Classroom not found" });
const badRequest = (res, message) => res.status(400).json({ message });
const fail = (next, err, publicMessage) => next(Object.assign(err, { publicMessage }));

router.get("/", async (req, res, next) => {
  try {
    const { capacity, building, status } = req.query;
    const filter = {};

    if (capacity !== undefined) {
      const min = Number(capacity);
      if (!Number.isInteger(min) || min < 1) {
        return badRequest(res, "capacity must be a positive whole number");
      }
      filter.capacity = { $gte: min };
    }
    if (building) filter.building = building;
    if (status) filter.status = status;

    for (const item of EQUIPMENT) {
      if (req.query[item] === "true") filter[`equipment.${item}`] = true;
    }

    const classrooms = await Classroom.find(filter).sort({ building: 1, name: 1 });
    return res.status(200).json(classrooms);
  } catch (err) {
    return fail(next, err, "Failed to fetch classrooms");
  }
});

router.get("/:id", validateObjectId, async (req, res, next) => {
  try {
    const classroom = await Classroom.findById(req.params.id);
    if (!classroom) return notFound(res);
    return res.status(200).json(classroom);
  } catch (err) {
    return fail(next, err, "Failed to fetch the classroom");
  }
});

router.post("/", verifyToken, isAdmin, async (req, res, next) => {
  try {
    const data = pickFields(req.body);
    const classroom = await Classroom.create(data);
    return res.status(201).json(classroom);
  } catch (err) {
    return fail(next, err, "Failed to create the classroom");
  }
});

router.put("/:id", verifyToken, isAdmin, validateObjectId, async (req, res, next) => {
  try {
    const data = pickFields(req.body);
    if (Object.keys(data).length === 0) return badRequest(res, "No valid fields to update");

    const classroom = await Classroom.findById(req.params.id);
    if (!classroom) return notFound(res);

    const { equipment, ...updates } = data;
    classroom.set(updates);
    for (const [key, value] of Object.entries(equipment || {})) {
      classroom.set(`equipment.${key}`, value);
    }

    const updatedClassroom = await classroom.save();
    return res.status(200).json(updatedClassroom);
  } catch (err) {
    return fail(next, err, "Failed to update the classroom");
  }
});

router.put("/:id/maintenance", verifyToken, isAdmin, validateObjectId, async (req, res, next) => {
  try {
    const status = req.body?.status || "maintenance";
    const classroom = await Classroom.findByIdAndUpdate(
      req.params.id,
      { status },
      { returnDocument: "after", runValidators: true }
    );
    if (!classroom) return notFound(res);
    return res.status(200).json(classroom);
  } catch (err) {
    return fail(next, err, "Failed to update the classroom status");
  }
});

router.delete("/:id", verifyToken, isAdmin, validateObjectId, async (req, res, next) => {
  try {
    const deletedClassroom = await Classroom.findByIdAndDelete(req.params.id);
    if (!deletedClassroom) return notFound(res);
    return res.status(200).json({ message: "Classroom deleted", classroom: deletedClassroom });
  } catch (err) {
    return fail(next, err, "Failed to delete the classroom");
  }
});

module.exports = router;