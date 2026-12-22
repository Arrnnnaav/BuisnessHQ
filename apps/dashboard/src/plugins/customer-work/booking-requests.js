export function pendingBookingRequests(appointments) {
  return appointments.filter((record) => record.booking && record.status === "planned").sort((left, right) => left.startAt.localeCompare(right.startAt));
}
