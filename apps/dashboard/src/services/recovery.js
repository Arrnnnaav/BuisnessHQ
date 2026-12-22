export function downloadRecoveryCode(code) {
  const url = URL.createObjectURL(new Blob([`BusinessOS recovery code\n\n${code}\n\nStore this securely. It can be used once to reset your password.\n`], { type: "text/plain" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "businessos-recovery-code.txt";
  anchor.click();
  URL.revokeObjectURL(url);
}
