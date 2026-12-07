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

router.get("/", async (req, res) => {
  const { capacity, building, status } = req.query;
  const filter = {};

  if (capacity) filter.capacity = { $gte: Number(capacity) || 0 };
  if (building) filter.building = building;
  if (status) filter.status = status;

  for (const item of EQUIPMENT) {
    if (req.query[item] === "true") filter[`equipment.${item}`] = true;
  }

  const classrooms = await Classroom.find(filter).sort({ building: 1, name: 1 });
  res.json(classrooms);
});

router.get("/:id", validateObjectId, async (req, res) => {
  const classroom = await Classroom.findById(req.params.id);
  if (!classroom) return notFound(res);
  res.json(classroom);
});

router.post("/", verifyToken, async (req, res) => {
  const data = pickFields(req.body);
  const classroom = await Classroom.create(data);
  res.status(201).json(classroom);
});

router.put("/:id", verifyToken, validateObjectId, async (req, res) => {
  const classroom = await Classroom.findById(req.params.id);
  if (!classroom) return notFound(res);

  const { equipment, ...updates } = pickFields(req.body);
  classroom.set(updates);
  for (const [key, value] of Object.entries(equipment || {})) {
    classroom.set(`equipment.${key}`, value);
  }

  const updatedClassroom = await classroom.save();
  res.json(updatedClassroom);
});

// add this new route
router.put("/:id/maintenance", verifyToken, isAdmin, validateObjectId, async (req, res) => {
  const status = req.body?.status || "maintenance";
  const classroom = await Classroom.findByIdAndUpdate(
    req.params.id,
    { status },
    { returnDocument: "after", runValidators: true }
  );
  if (!classroom) return notFound(res);
  res.json(classroom);
});

router.delete("/:id", verifyToken, validateObjectId, async (req, res) => {
  const deletedClassroom = await Classroom.findByIdAndDelete(req.params.id);
  if (!deletedClassroom) return notFound(res);
  res.json(deletedClassroom);
});

module.exports = router;