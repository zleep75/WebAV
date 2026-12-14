import type { AVCanvas } from '../src';

export function usesNativeMP4Export() {
  return (
    /AppleWebKit/.test(navigator.userAgent) &&
    !/(Chrome|Chromium|Edg|OPR)\//.test(navigator.userAgent)
  );
}

export async function recordCanvasMP4(
  canvas: AVCanvas,
  duration: number,
  signal: AbortSignal,
  onProgress: (progress: number) => void,
): Promise<Blob> {
  signal.throwIfAborted();
  if (typeof MediaRecorder === 'undefined')
    throw Error('当前浏览器不支持 MP4 录制，请使用 Chrome 导出。');
  const mimeType = ['video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/mp4'].find(
    (type) => MediaRecorder.isTypeSupported(type),
  );
  if (!mimeType) throw Error('当前浏览器不支持 MP4 录制，请使用 Chrome 导出。');
  if (!(duration > 0) || !Number.isFinite(duration))
    throw Error('导出时长无效');
  canvas.pause();
  await canvas.previewFrame(0);
  signal.throwIfAborted();
  const captured = canvas.captureStream();
  // captureStream shares AVCanvas's audio destination. Stop only our clones,
  // never the original audio track, so preview audio survives repeated exports.
  const stream = captured.clone();
  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond: 5_000_000,
    });
  } catch (error) {
    stream.getTracks().forEach((track) => track.stop());
    captured.getVideoTracks().forEach((track) => track.stop());
    throw error;
  }
  return new Promise<Blob>((resolve, reject) => {
    const chunks: Blob[] = [];
    let finished = false;
    let failure: unknown;
    let stopTimer: ReturnType<typeof setTimeout> | undefined;
    const cleanup = () => {
      clearTimeout(stopTimer);
      unsubscribeTime();
      unsubscribePause();
      signal.removeEventListener('abort', onAbort);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      canvas.pause();
      stream.getTracks().forEach((track) => track.stop());
      captured.getVideoTracks().forEach((track) => track.stop());
    };
    const finish = () => {
      if (finished) return;
      finished = true;
      cleanup();
      if (failure) {
        reject(failure);
        return;
      }
      const blob = new Blob(chunks, { type: 'video/mp4' });
      if (!blob.size) {
        reject(Error('浏览器没有生成视频数据，请使用 Chrome 导出。'));
        return;
      }
      onProgress(100);
      resolve(blob);
    };
    const stop = (error?: unknown) => {
      if (finished) return;
      failure ??= error;
      if (recorder.state === 'inactive') finish();
      else {
        try {
          recorder.stop();
        } catch (reason) {
          failure ??= reason;
          finish();
        }
      }
    };
    const onAbort = () =>
      stop(signal.reason ?? new DOMException('已取消导出', 'AbortError'));
    const onVisibilityChange = () => {
      if (document.hidden)
        stop(Error('Safari 导出需要保持页面在前台，请返回页面后重新导出。'));
    };
    const unsubscribeTime = canvas.on('timeupdate', (time) => {
      onProgress(Math.min(99, Math.round((time / (duration * 1e6)) * 100)));
    });
    const unsubscribePause = canvas.on('paused', () => stop());
    recorder.ondataavailable = (event) => {
      if (event.data.size) chunks.push(event.data);
    };
    recorder.onstop = finish;
    recorder.onerror = () =>
      stop(Error('浏览器 MP4 录制失败，请使用 Chrome 导出。'));
    recorder.onstart = () => {
      if (finished) return;
      try {
        canvas.play({ start: 0, end: duration * 1e6 });
      } catch (reason) {
        stop(reason);
      }
    };
    signal.addEventListener('abort', onAbort, { once: true });
    document.addEventListener('visibilitychange', onVisibilityChange);
    stopTimer = setTimeout(
      () => stop(Error('Safari 录制超时，请保持页面在前台后重试。')),
      duration * 1000 + 15_000,
    );
    if (signal.aborted) {
      onAbort();
      return;
    }
    try {
      recorder.start(1000);
    } catch (reason) {
      failure = reason;
      finish();
    }
  });
}

// Metadata alone can be readable even when the first encoded frame is corrupt.
// Wait for an actually decoded video frame before offering the download.
export async function verifyVideoBlob(blob: Blob, signal: AbortSignal) {
  signal.throwIfAborted();
  const url = URL.createObjectURL(blob);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.style.display = 'none';
  document.body.appendChild(video);
  try {
    await new Promise<void>((resolve, reject) => {
      const finish = (error?: unknown) => {
        clearTimeout(timeout);
        signal.removeEventListener('abort', onAbort);
        video.onloadeddata = null;
        video.onerror = null;
        if (error) reject(error);
        else resolve();
      };
      const onAbort = () =>
        finish(signal.reason ?? new DOMException('已取消导出', 'AbortError'));
      const timeout = setTimeout(
        () => finish(Error('导出文件解码检查超时，请使用 Chrome 导出。')),
        15_000,
      );
      video.onloadeddata = () =>
        finish(
          video.videoWidth > 0 && video.videoHeight > 0
            ? undefined
            : Error('导出文件没有可播放的视频轨道。'),
        );
      video.onerror = () =>
        finish(
          Error(
            `导出文件无法解码（错误 ${video.error?.code ?? '未知'}），请使用 Chrome 导出。`,
          ),
        );
      signal.addEventListener('abort', onAbort, { once: true });
      if (signal.aborted) {
        onAbort();
        return;
      }
      video.src = url;
      video.load();
    });
  } finally {
    video.removeAttribute('src');
    video.load();
    video.remove();
    URL.revokeObjectURL(url);
  }
}
