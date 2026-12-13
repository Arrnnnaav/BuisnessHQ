// Run the packaged shutdown checks with the same Node runtime as the desktop
// shell. The verifier must hash the ASAR file itself, not open it as a folder.
process.noAsar = true;
import("./desktop-packaged-shutdown.test.mjs");
