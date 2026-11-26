export async function backupAndRestart({ stop, backup, restart }) {
  await stop();
  let result; let failure;
  try { result = await backup(); }
  catch (error) { failure = error; }
  try { await restart(); }
  catch (restartFailure) {
    if (failure) {
      const error = new AggregateError([failure, restartFailure], "The backup could not be confirmed and BusinessOS could not reopen. Restart BusinessOS, then create and verify a new backup.");
      error.code = "BACKUP_AND_RESTART_FAILED";
      throw error;
    }
    const error = new Error("The encrypted backup was saved, but BusinessOS could not reopen. Restart BusinessOS before continuing, then verify your backup.", { cause: restartFailure });
    error.code = "BACKUP_SAVED_RESTART_FAILED";
    throw error;
  }
  if (failure) throw failure;
  return result;
}
