const OPERATING_HOURS = {
  start: 8 * 60,
  end: 22 * 60,
  startTime: "08:00",
  endTime: "22:00",
};

function parseTime(value) {
  if (typeof value !== "string") return null;
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

function formatTime(minutes) {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

module.exports = { OPERATING_HOURS, parseTime, formatTime };
