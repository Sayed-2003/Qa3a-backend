const router = require("express").Router();
const mongoose = require("mongoose")
const Booking = require("../models/Booking");
const Classroom = require("../models/Classroom");
const verifyToken = require("../middleware/verifyToken");
const validateObjectId = require("../middleware/validateObjectId");
const isAdmin = require("../middleware/isAdmin");
const { OPERATING_HOURS, parseTime } = require("../utils/bookingTime");
const { createBookingsSafely } = require("../utils/safeBooking")
const { campusNow } = require("../utils/campusTime")
const { describeBooking, notifyUser, notifyAdmins } = require("../utils/notify")
const { promoteWaitlist } = require("../utils/waitlist")

const FIELDS = ["classroom", "date", "startTime", "endTime", "purpose", "attendees"];
const VALID_STATUSES = ["pending", "approved", "rejected", "cancelled"];
const MAX_REPEAT_WEEKS = 12
const WEEK_MS = 7 * 24 * 60 * 60 * 1000

const pickFields = (body = {}) =>
    Object.fromEntries(FIELDS.filter((oneField) => body[oneField] !== undefined).map((oneField) => [oneField, body[oneField]]));

const notFound = (res) => res.status(404).json({ message: "Booking not found" });
const badRequest = (res, message) => res.status(400).json({ message });
const fail = (next, err, publicMessage) => next(Object.assign(err, { publicMessage }));

function bookingMoment(booking, time) {
    const moment = new Date(booking.date)
    moment.setUTCHours(0, parseTime(time) || 0, 0, 0)
    return moment
}

const getDayRange = (dateInput) => {
    const start = new Date(dateInput);
    start.setUTCHours(0, 0, 0, 0);
    const end = new Date(dateInput);
    end.setUTCHours(23, 59, 59, 999);
    return { start, end };
};

// POST /bookings
router.post("/", verifyToken, async (req, res, next) => {
    try {
        const data = pickFields(req.body);
        const { classroom, date, startTime, endTime, attendees } = data;

        if (!classroom || !date || !startTime || !endTime || !data.purpose || attendees === undefined) {
            return badRequest(res, "classroom, date, startTime, endTime, purpose, and attendees are required");
        }

        const startMinutes = parseTime(startTime);
        const endMinutes = parseTime(endTime);
        if (startMinutes === null || endMinutes === null) {
            return badRequest(res, "startTime and endTime must use HH:mm (24-hour) format");
        }
        if (startMinutes >= endMinutes) {
            return badRequest(res, "endTime must be after startTime");
        }
        if (startMinutes < OPERATING_HOURS.start || endMinutes > OPERATING_HOURS.end) {
            return badRequest(res, "Bookings must be within 08:00-22:00");
        }

        const room = await Classroom.findById(classroom);
        if (!room) return res.status(404).json({ message: "Classroom not found" });

        if (room.status === "maintenance") {
            return badRequest(res, "Classroom is currently under maintenance");
        }

        const count = Number(attendees);
        if (!Number.isInteger(count) || count < 1) {
            return badRequest(res, "attendees must be a positive whole number");
        }
        if (count > room.capacity) {
            return badRequest(res, `Attendees (${count}) exceed classroom capacity (${room.capacity})`);
        }

        const { start } = getDayRange(date)
        if (Number.isNaN(start.getTime())) {
            return badRequest(res, "Invalid booking date");
        }
        if (bookingMoment({ date: start }, startTime) <= campusNow()) {
            return badRequest(res, "You can only book a time in the future")
        }

        const repeatWeeks = req.body.repeatWeeks === undefined ? 1 : Number(req.body.repeatWeeks)
        if (!Number.isInteger(repeatWeeks) || repeatWeeks < 1 || repeatWeeks > MAX_REPEAT_WEEKS) {
            return badRequest(res, `repeatWeeks must be a whole number from 1 to ${MAX_REPEAT_WEEKS}`)
        }

        const seriesId = repeatWeeks > 1 ? new mongoose.Types.ObjectId() : undefined
        const bookingsData = []
        for (let week = 0; week < repeatWeeks; week++) {
            bookingsData.push({
                ...data,
                date: new Date(start.getTime() + week * WEEK_MS),
                attendees: count,
                user: req.user._id,
                seriesId,
            })
        }

        const result = await createBookingsSafely(classroom, bookingsData)

        if (result.conflict) {
            const conflictDay = result.failedBooking.date.toISOString().slice(0, 10)
            return res.status(409).json({
                message: repeatWeeks > 1
                    ? `The booking on ${conflictDay} conflicts with an existing booking, so no weeks were booked`
                    : "Time slot conflicts with an existing booking",
                conflict: result.conflict,
            })
        }
        if (result.busy) {
            return res.status(409).json({ message: "This classroom is being booked right now. Please try again" })
        }

        const weeksText = repeatWeeks > 1 ? `, repeating weekly for ${repeatWeeks} weeks` : ""
        await notifyAdmins(`New booking request from ${req.user.username} for ${describeBooking(result.createdBookings[0], room.name)}${weeksText}`, "/admin/bookings")

        if (repeatWeeks > 1) {
            return res.status(201).json({ ...result.createdBookings[0].toJSON(), seriesBookings: result.createdBookings })
        }
        return res.status(201).json(result.createdBookings[0])
    } catch (err) {
        return fail(next, err, "Failed to create booking");
    }
});

// GET /bookings/me (upcoming & past)
router.get("/me", verifyToken, async (req, res, next) => {
    try {
        const bookings = await Booking.find({ user: req.user._id })
            .populate("classroom")
            .populate("approvedBy", "username email")
            .sort({ date: 1, startTime: 1 });

        const now = campusNow()
        const upcoming = [];
        const past = [];

        for (const booking of bookings) {
            const bookingEnd = bookingMoment(booking, booking.endTime)

            if (bookingEnd >= now) {
                upcoming.push(booking);
            } else {
                past.push(booking);
            }
        }

        if (req.query.type === "upcoming") return res.status(200).json(upcoming);
        if (req.query.type === "past") return res.status(200).json(past);

        return res.status(200).json({ upcoming, past });
    } catch (err) {
        return fail(next, err, "Failed to fetch your bookings");
    }
});

// GET /bookings (admin, filter by status)
router.get("/", verifyToken, isAdmin, async (req, res, next) => {
    try {
        const { status } = req.query;
        const filter = {};

        if (status) {
            if (!VALID_STATUSES.includes(status)) {
                return badRequest(res, "Invalid booking status filter");
            }
            filter.status = status;
        }

        const bookings = await Booking.find(filter)
            .populate("user", "username email")
            .populate("classroom")
            .populate("approvedBy", "username email")
            .sort({ date: -1, startTime: 1 });

        return res.status(200).json(bookings);
    } catch (err) {
        return fail(next, err, "Failed to fetch bookings");
    }
});

// PUT /bookings/:id/approve (admin)
router.put("/:id/approve", verifyToken, isAdmin, validateObjectId, async (req, res, next) => {
    try {
        const booking = await Booking.findById(req.params.id);
        if (!booking) return notFound(res);

        if (booking.status !== "pending") {
            return badRequest(res, `Cannot approve a ${booking.status} booking`);
        }
        if (bookingMoment(booking, booking.endTime) <= campusNow()) {
            return badRequest(res, "This booking has already ended, reject it instead")
        }

        booking.status = "approved";
        booking.approvedBy = req.user._id;
        if (req.body?.adminNote !== undefined) booking.adminNote = req.body.adminNote;

        const updatedBooking = await booking.save();
        const foundClassroom = await Classroom.findById(booking.classroom).select("name")
        const note = booking.adminNote ? ` Note: ${booking.adminNote}` : ""
        await notifyUser(booking.user, `Your booking for ${describeBooking(booking, foundClassroom?.name)} was approved.${note}`, "/my-bookings")
        return res.status(200).json(updatedBooking);
    } catch (err) {
        return fail(next, err, "Failed to approve the booking");
    }
});

// PUT /bookings/:id/reject (admin)
router.put("/:id/reject", verifyToken, isAdmin, validateObjectId, async (req, res, next) => {
    try {
        const booking = await Booking.findById(req.params.id);
        if (!booking) return notFound(res);

        if (booking.status !== "pending") {
            return badRequest(res, `Cannot reject a ${booking.status} booking`);
        }

        booking.status = "rejected";
        booking.approvedBy = req.user._id;
        if (req.body?.adminNote !== undefined) booking.adminNote = req.body.adminNote;

        const updatedBooking = await booking.save();
        const foundClassroom = await Classroom.findById(booking.classroom).select("name")
        const note = booking.adminNote ? ` Reason: ${booking.adminNote}` : ""
        await notifyUser(booking.user, `Your booking for ${describeBooking(booking, foundClassroom?.name)} was rejected.${note}`, "/my-bookings")
        await promoteWaitlist(booking.classroom, booking.date)
        return res.status(200).json(updatedBooking);
    } catch (err) {
        return fail(next, err, "Failed to reject the booking");
    }
});

// PUT /bookings/:id/cancel (owner)
router.put("/:id/cancel", verifyToken, validateObjectId, async (req, res, next) => {
    try {
        const booking = await Booking.findById(req.params.id);
        if (!booking) return notFound(res);

        if (booking.user.toString() !== req.user._id.toString()) {
            return res.status(403).json({ message: "Not authorized to cancel this booking" });
        }

        if (["rejected", "cancelled"].includes(booking.status)) {
            return badRequest(res, `Booking is already ${booking.status}`);
        }
        if (bookingMoment(booking, booking.endTime) <= campusNow()) {
            return badRequest(res, "This booking has already ended")
        }

        booking.status = "cancelled";
        const updatedBooking = await booking.save();
        await promoteWaitlist(booking.classroom, booking.date)
        return res.status(200).json(updatedBooking);
    } catch (err) {
        return fail(next, err, "Failed to cancel the booking");
    }
});

router.put("/series/:seriesId/approve", verifyToken, isAdmin, async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.seriesId)) {
            return res.status(404).json({ message: "Series not found" })
        }
        const pendingBookings = await Booking.find({ seriesId: req.params.seriesId, status: "pending" })
        const now = campusNow()
        const openBookings = pendingBookings.filter((oneBooking) => bookingMoment(oneBooking, oneBooking.endTime) > now)
        if (openBookings.length === 0) {
            return res.status(400).json({ message: "There are no pending weeks left to approve" })
        }

        for (const oneBooking of openBookings) {
            oneBooking.status = "approved"
            oneBooking.approvedBy = req.user._id
            if (req.body?.adminNote !== undefined) oneBooking.adminNote = req.body.adminNote
            await oneBooking.save()
        }

        const foundClassroom = await Classroom.findById(openBookings[0].classroom).select("name")
        await notifyUser(openBookings[0].user, `Your weekly booking for ${describeBooking(openBookings[0], foundClassroom?.name)} was approved for ${openBookings.length} weeks`, "/my-bookings")
        res.status(200).json({ message: `Approved ${openBookings.length} weeks`, approved: openBookings.length })
    } catch (err) {
        console.error(err)
        res.status(500).json({ message: "Internal Server Error" })
    }
})

router.put("/series/:seriesId/cancel", verifyToken, async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.seriesId)) {
            return res.status(404).json({ message: "Series not found" })
        }
        const seriesBookings = await Booking.find({ seriesId: req.params.seriesId, status: { $in: ["pending", "approved"] } })
        if (seriesBookings.some((oneBooking) => oneBooking.user.toString() !== req.user._id.toString())) {
            return res.status(403).json({ message: "Not authorized to cancel this booking" })
        }

        const now = campusNow()
        const futureBookings = seriesBookings.filter((oneBooking) => bookingMoment(oneBooking, oneBooking.startTime) > now)
        if (futureBookings.length === 0) {
            return res.status(400).json({ message: "There are no future weeks left to cancel" })
        }

        await Booking.updateMany({ _id: { $in: futureBookings.map((oneBooking) => oneBooking._id) } }, { status: "cancelled" })
        for (const oneBooking of futureBookings) {
            await promoteWaitlist(oneBooking.classroom, oneBooking.date)
        }
        res.status(200).json({ message: `Cancelled ${futureBookings.length} weeks`, cancelled: futureBookings.length })
    } catch (err) {
        console.error(err)
        res.status(500).json({ message: "Internal Server Error" })
    }
})

module.exports = router;