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

  const bookingOnlyIndex = indexes.find((index) =>
    index.unique &&
    index.key.booking === 1 &&
    Object.keys(index.key).length === 1
  )

  if (bookingOnlyIndex) {
    await collection.dropIndex(bookingOnlyIndex.name)
  }

  await collection.createIndex(
    { booking: 1, student: 1 },
    {
      name: "booking_1_student_1",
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
