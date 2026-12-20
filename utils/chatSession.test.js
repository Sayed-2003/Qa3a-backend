const { isSessionActive, sessionWindow } = require("./chatSession")

const booking = {
  date: new Date("2026-12-18T00:00:00.000Z"),
  startTime: "10:00",
  endTime: "11:00",
}

describe("class chat session window in Bahrain time (UTC+3)", () => {
  test("opens 15 minutes before class and closes 30 minutes after", () => {
    const window = sessionWindow(booking)

    expect(window.opensAt.toISOString()).toBe("2026-12-18T06:45:00.000Z")
    expect(window.closesAt.toISOString()).toBe("2026-12-18T08:30:00.000Z")
  })

  test.each([
    ["2026-12-18T06:45:00.000Z", true],
    ["2026-12-18T08:30:00.000Z", true],
    ["2026-12-18T06:44:59.000Z", false],
    ["2026-12-18T08:30:01.000Z", false],
  ])("is active at %s: %s", (time, expected) => {
    expect(isSessionActive(booking, new Date(time))).toBe(expected)
  })
})
