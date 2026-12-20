const TIME_ZONE = process.env.TIME_ZONE || "Asia/Bahrain"

const formatter = new Intl.DateTimeFormat("en-US", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
})

function campusNow(realDate = new Date()) {
  const parts = Object.fromEntries(formatter.formatToParts(realDate).map((onePart) => [onePart.type, onePart.value]))
  return new Date(Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
    realDate.getUTCMilliseconds(),
  ))
}

function campusToday() {
  return campusNow().toISOString().slice(0, 10)
}

function campusDayStart() {
  return new Date(`${campusToday()}T00:00:00.000Z`)
}

function campusNowMinutes() {
  const now = campusNow()
  return now.getUTCHours() * 60 + now.getUTCMinutes()
}

function toRealTime(campusDate) {
  const offset = campusNow(campusDate).getTime() - campusDate.getTime()
  return new Date(campusDate.getTime() - offset)
}

module.exports = { TIME_ZONE, campusNow, campusToday, campusDayStart, campusNowMinutes, toRealTime }
