// Downloads that the inline script in index.html started before this code arrived. Each one is
// handed over once; anything it didn't start (or that failed) is fetched from the network as usual.
const take = (url) => window.__pf?.(url) ?? Promise.resolve(null);

// The file as a Blob.
export const blobOf = (url) => take(url).then((b) => b || fetch(url).then((r) => r.blob()));

// A URL that a three.js loader can read the file from, given to start(src, release). It's a blob: URL
// when the download already happened; start calls release() once the loader has finished with it.
// The manager counts the file from now, so a "nothing pending" check can't pass while it's handed over.
export function withSource(url, manager, start) {
  const key = `${url}#prefetch`;
  manager.itemStart(key);
  take(url).then((blob) => {
    const src = blob ? URL.createObjectURL(blob) : url;
    start(src, () => { if (blob) URL.revokeObjectURL(src); });
    manager.itemEnd(key);   // after start(), which has registered the real load with the manager
  });
}
