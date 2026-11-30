// Files the server makes: downloaded by the browser, and named as the server names them.

/** Hands a downloaded file to the browser to save, with its name. */
export function saveFile(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** A name safe for a file, as the server names its reports. */
export function fileStem(text: string): string {
  return Array.from(text).map((char) => (/[A-Za-z0-9\-_.]/.test(char) ? char : "_")).join("");
}
