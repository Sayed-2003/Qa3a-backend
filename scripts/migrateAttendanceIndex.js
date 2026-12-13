require("dotenv").config();

const mongoose = require("mongoose");
require("../models/Attendance");

async function migrateAttendanceIndex() {
  await mongoose.connect(process.env.MONGODB_URI);
  const collection = mongoose.connection.collection("attendances");
  const indexes = await collection.indexes();
  const legacyIndex = indexes.find((index) =>
    index.unique &&
    index.key.user === 1 &&
    index.key.classroom === 1 &&
    index.key.date === 1 &&
    Object.keys(index.key).length === 3
  );

  if (legacyIndex) {
    await collection.dropIndex(legacyIndex.name);
  }

  await collection.createIndex(
    { booking: 1 },
    {
      name: "booking_1",
      unique: true,
      partialFilterExpression: { booking: { $type: "objectId" } },
    },
  );
}

migrateAttendanceIndex()
  .then(() => console.log("Attendance booking index is ready"))
  .catch((error) => {
    console.error("Failed to migrate attendance index", error);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
