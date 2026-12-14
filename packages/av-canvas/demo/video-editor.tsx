import {
  Timeline,
  TimelineRow,
  TimelineState,
} from '@xzdarcy/react-timeline-editor';
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AVCanvas } from '../src';
import { Icon, Inspector, LibraryFilter, MediaLibrary } from './editor-panels';
import {
  recordCanvasMP4,
  usesNativeMP4Export,
  verifyVideoBlob,
} from './editor-safari-export';
import {
  EditorSession,
  EditorSnapshot,
  MediaKind,
  downloadURL,
  exportWriter,
  kindNames,
  timecode,
  trackKinds,
} from './editor-session';
import './video-editor.css';

function App() {
  const canvasElement = useRef<HTMLDivElement>(null);
  const previewElement = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const timeline = useRef<TimelineState | null>(null);
  const session = useRef<EditorSession | null>(null);
  const abortExport = useRef<AbortController | null>(null);
  const busyRef = useRef(false);
  const [snapshot, setSnapshot] = useState<EditorSnapshot>({
    items: [],
    selectedId: null,
  });
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [filter, setFilter] = useState<LibraryFilter>('all');
  const [scale, setScale] = useState(2);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [capture, setCapture] = useState<string | null>(null);
  const [help, setHelp] = useState(false);
  const { items, selectedId } = snapshot;
  const selected = items.find((item) => item.id === selectedId);
  const duration = Math.max(
    0,
    ...items.map(
      ({ sprite }) => (sprite.time.offset + sprite.time.duration) / 1e6,
    ),
  );
  const locked = !ready || busy || exporting;
  const nativeExport = usesNativeMP4Export();

  useEffect(() => {
    if (!canvasElement.current) return;
    try {
      const canvas = new AVCanvas(canvasElement.current, {
        bgColor: '#000000',
        width: 1280,
        height: 720,
      });
      const editor = new EditorSession(canvas, setSnapshot);
      session.current = editor;
      canvas.on('timeupdate', (microseconds) => {
        editor.time = microseconds / 1e6;
        setTime(editor.time);
        timeline.current?.setTime(editor.time);
      });
      canvas.on('playing', () => setPlaying(true));
      canvas.on('paused', () => setPlaying(false));
      setReady(true);
      return () => {
        abortExport.current?.abort();
        editor.dispose();
        session.current = null;
      };
    } catch (reason) {
      setError(
        `编辑器初始化失败：${reason instanceof Error ? reason.message : String(reason)}。请使用 localhost 或 HTTPS 地址。`,
      );
      return;
    }
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 4500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  function report(reason: unknown) {
    if (reason instanceof DOMException && reason.name === 'AbortError') return;
    setError(reason instanceof Error ? reason.message : String(reason));
  }

  async function run(operation: (editor: EditorSession) => Promise<unknown>) {
    const editor = session.current;
    if (!editor || busyRef.current || abortExport.current) return;
    busyRef.current = true;
    setBusy(true);
    setError('');
    editor.canvas.pause();
    try {
      await operation(editor);
    } catch (reason) {
      report(reason);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function seek(seconds: number) {
    if (locked) return;
    try {
      await session.current?.seek(seconds);
      const next = session.current?.time ?? 0;
      setTime(next);
      timeline.current?.setTime(next);
    } catch (reason) {
      report(reason);
    }
  }

  async function select(id: string) {
    if (locked) return;
    try {
      await session.current?.select(id);
    } catch (reason) {
      report(reason);
    }
  }

  async function togglePlayback() {
    if (locked || duration === 0) return;
    try {
      const editor = session.current!;
      if (playing) editor.canvas.pause();
      else {
        await editor.flushText();
        editor.canvas.play({
          start: (editor.time >= duration - 0.02 ? 0 : editor.time) * 1e6,
        });
      }
    } catch (reason) {
      report(reason);
    }
  }

  async function exportVideo() {
    const editor = session.current;
    if (!editor || locked || items.length === 0 || abortExport.current) return;
    const controller = new AbortController();
    abortExport.current = controller;
    setExporting(true);
    setProgress(0);
    setError('');
    editor.canvas.pause();
    let sink: WritableStream<Uint8Array> | undefined;
    let combinator:
      | Awaited<ReturnType<AVCanvas['createCombinator']>>
      | undefined;
    const previousTime = editor.time;
    try {
      sink = await exportWriter();
      await editor.flushText();
      controller.signal.throwIfAborted();
      if (nativeExport) {
        const blob = await recordCanvasMP4(
          editor.canvas,
          editor.duration,
          controller.signal,
          setProgress,
        );
        await verifyVideoBlob(blob, controller.signal);
        await blob.stream().pipeTo(sink, { signal: controller.signal });
      } else {
        combinator = await editor.canvas.createCombinator();
        combinator.on('OutputProgress', (value) =>
          setProgress(Math.round(value * 100)),
        );
        await combinator.output().pipeTo(sink, { signal: controller.signal });
      }
      setNotice('视频合成完成，已保存或开始下载');
    } catch (reason) {
      if (sink && !sink.locked) await sink.abort().catch(() => {});
      if (reason instanceof DOMException && reason.name === 'AbortError')
        setNotice('已取消导出');
      else
        setError(
          `导出视频失败：${reason instanceof Error ? reason.message : String(reason)}`,
        );
    } finally {
      combinator?.destroy();
      if (nativeExport && session.current === editor)
        await editor.seek(previousTime).catch(report);
      abortExport.current = null;
      setExporting(false);
    }
  }

  const rows: TimelineRow[] = trackKinds.map((kind) => ({
    id: kind,
    actions: items
      .filter((item) => item.kind === kind)
      .map((item) => ({
        id: item.id,
        start: item.sprite.time.offset / 1e6,
        end: (item.sprite.time.offset + item.sprite.time.duration) / 1e6,
        effectId: kind,
        movable: !locked,
        flexible: !locked,
        minStart: 0,
      })),
  }));

  return (
    <div className="webav-editor">
      <header className="app-header">
        <div className="brand">
          <span className="brand-mark">
            <i />
            <i />
            <i />
          </span>
          <h1>网页视频编辑器</h1>
        </div>
        <div className="header-tab">视频编辑</div>
        <div className="header-project">
          未命名项目<span>1280 × 720</span>
        </div>
        <div className="header-actions">
          <button className="quiet" onClick={() => setHelp(true)}>
            操作指南
          </button>
          <button
            className="primary export-button"
            disabled={locked || items.length === 0}
            onClick={() => void exportVideo()}
          >
            <Icon name="download" />
            导出 MP4
          </button>
        </div>
      </header>
      <main className="editor-workspace">
        <nav className="tool-rail" aria-label="素材类型">
          {(['all', 'video', 'audio', 'image', 'text'] as const).map((kind) => (
            <button
              key={kind}
              className={filter === kind ? 'active' : ''}
              onClick={() => setFilter(kind)}
              aria-pressed={filter === kind}
            >
              <Icon name={kind === 'all' ? 'layers' : kind} size={19} />
              <span>{kind === 'all' ? '素材' : kindNames[kind]}</span>
            </button>
          ))}
        </nav>
        <MediaLibrary
          items={items}
          selectedId={selectedId}
          filter={filter}
          locked={locked}
          onSelect={(id) => void select(id)}
          onImport={() => fileInput.current?.click()}
          onExample={(kind) => void run((editor) => editor.addExample(kind))}
          onAddText={() => void run((editor) => editor.addText())}
        />
        <section className="preview-panel panel">
          <div className="preview-heading">
            <span>时间轴预览</span>
            <div>
              <button
                className="quiet"
                onClick={() =>
                  void previewElement.current
                    ?.requestFullscreen?.()
                    .catch(report)
                }
              >
                <Icon name="expand" size={13} />
                适应
              </button>
              <span className="aspect-label">16:9</span>
            </div>
          </div>
          <div className="preview-stage" ref={previewElement}>
            <div
              className="canvas-surface"
              ref={canvasElement}
              onDoubleClick={() => {
                if (selected?.text)
                  document
                    .querySelector<HTMLTextAreaElement>(
                      '.text-properties textarea',
                    )
                    ?.focus();
              }}
            />
            {items.length === 0 && (
              <div className="preview-empty">
                <Icon name="video" size={36} />
                <p>从第一个片段开始</p>
                <span>导入视频、音频、图片，或添加文字</span>
              </div>
            )}
          </div>
          <div className="transport">
            <div className="time-display">
              <strong>{timecode(time)}</strong>
              <span>/ {timecode(duration)}</span>
            </div>
            <div className="playback-buttons">
              <button
                aria-label="回到开头"
                disabled={locked || !duration}
                onClick={() => void seek(0)}
              >
                <Icon name="start" size={15} />
              </button>
              <button
                className="play-button"
                aria-label={playing ? '暂停' : '播放'}
                disabled={locked || !duration}
                onClick={() => void togglePlayback()}
              >
                <Icon name={playing ? 'pause' : 'play'} size={19} />
              </button>
              <button
                aria-label="跳到结尾"
                disabled={locked || !duration}
                onClick={() => void seek(Math.max(0, duration - 0.04))}
              >
                <Icon name="end" size={15} />
              </button>
            </div>
            <button
              aria-label="预览截图"
              title="预览截图"
              disabled={locked || !items.length}
              onClick={() => {
                session.current?.canvas.pause();
                setCapture(session.current?.canvas.captureImage() ?? null);
              }}
            >
              <Icon name="capture" />
            </button>
          </div>
        </section>
        <Inspector
          item={selected}
          locked={locked}
          onTextChange={(id, text) => {
            const editor = session.current;
            if (!editor) return;
            editor.canvas.pause();
            void editor.updateText(id, text).catch(report);
          }}
          onTimingChange={(id, start, length) =>
            session.current?.setTiming(id, start, length)
          }
          onRefresh={() => session.current?.publish()}
        />
        <section className="timeline-panel panel">
          <div className="timeline-toolbar">
            <div className="timeline-tools">
              <button
                disabled={locked}
                onClick={() => fileInput.current?.click()}
              >
                <Icon name="plus" size={14} />
                导入素材
              </button>
              <button
                disabled={locked}
                onClick={() => void run((editor) => editor.addText())}
              >
                <Icon name="text" size={14} />
                添加文字
              </button>
              <span className="toolbar-divider" />
              <button
                disabled={locked || !selectedId}
                onClick={() =>
                  selectedId && void run((editor) => editor.split(selectedId))
                }
              >
                <Icon name="split" size={14} />
                分割
              </button>
              <button
                disabled={locked || !selectedId}
                onClick={() =>
                  selectedId &&
                  void run((editor) => editor.duplicate(selectedId))
                }
              >
                <Icon name="copy" size={14} />
                复制
              </button>
              <button
                disabled={locked || !selectedId}
                onClick={() => {
                  if (selectedId) session.current?.remove(selectedId);
                }}
              >
                <Icon name="trash" size={14} />
                删除
              </button>
            </div>
            <label className="timeline-zoom">
              缩放
              <input
                aria-label="时间轴缩放"
                type="range"
                min="1"
                max="12"
                value={13 - scale}
                onChange={(event) => setScale(13 - Number(event.target.value))}
              />
            </label>
          </div>
          <div className="timeline-content">
            <div className="track-labels">
              <div className="track-label-heading">全部轨道</div>
              {trackKinds.map((kind: MediaKind) => (
                <div key={kind} className={`track-label kind-${kind}`}>
                  <Icon name={kind} size={14} />
                  <span>{kindNames[kind]} 1</span>
                </div>
              ))}
            </div>
            <div className="timeline-grid">
              <Timeline
                ref={timeline}
                editorData={rows}
                effects={{}}
                onChange={() => {}}
                style={{ width: '100%', height: '100%' }}
                scale={scale}
                scaleWidth={100}
                rowHeight={48}
                scaleSplitCount={5}
                autoScroll
                onClickTimeArea={(seconds) => {
                  void seek(seconds);
                  return !locked;
                }}
                onCursorDragEnd={(seconds) => void seek(seconds)}
                onClickAction={(_, { action }) => void select(action.id)}
                onDoubleClickAction={(_, { action }) => {
                  void select(action.id).then(() =>
                    document
                      .querySelector<HTMLTextAreaElement>(
                        '.text-properties textarea',
                      )
                      ?.focus(),
                  );
                }}
                disableDrag={locked}
                onActionMoving={({ action, row }) =>
                  !locked &&
                  items.find((item) => item.id === action.id)?.kind === row.id
                }
                onActionMoveEnd={({ action, start, end }) =>
                  session.current?.setTiming(action.id, start, end - start)
                }
                onActionResizing={({ dir, action, start, end }) => {
                  if (locked || dir === 'left') return false;
                  const item = items.find((entry) => entry.id === action.id);
                  return (
                    !!item &&
                    end - start >= 0.1 &&
                    (end - start) * 1e6 <=
                      item.sourceDuration / item.sprite.time.playbackRate
                  );
                }}
                onActionResizeEnd={({ action, start, end }) =>
                  session.current?.setTiming(action.id, start, end - start)
                }
                getActionRender={(action) => {
                  const item = items.find((entry) => entry.id === action.id);
                  return (
                    <div
                      className={`timeline-clip kind-${item?.kind} ${selectedId === action.id ? 'selected' : ''}`}
                      title={item?.name}
                    >
                      <span>
                        <Icon name={item?.kind ?? 'video'} size={12} />
                        {item?.name}
                      </span>
                      <small>{(action.end - action.start).toFixed(1)}s</small>
                    </div>
                  );
                }}
              />
            </div>
          </div>
        </section>
      </main>
      <input
        ref={fileInput}
        hidden
        type="file"
        accept="video/mp4,video/quicktime,audio/*,image/*,.mp4,.mov,.m4a"
        multiple
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = '';
          void run(async (editor) => {
            const failures: string[] = [];
            for (const file of files) {
              try {
                await editor.addFile(file);
              } catch (reason) {
                failures.push(
                  reason instanceof Error ? reason.message : String(reason),
                );
              }
            }
            if (failures.length) throw Error(failures.join('\n'));
          });
        }}
      />
      {notice && (
        <div className="notice" role="status">
          {notice}
        </div>
      )}
      {busy && (
        <div className="busy-indicator" role="status">
          正在处理素材…
        </div>
      )}
      {error && (
        <div className="error-notice" role="alert">
          <span>{error}</span>
          <button aria-label="关闭错误提示" onClick={() => setError('')}>
            <Icon name="close" size={14} />
          </button>
        </div>
      )}
      {exporting && (
        <div className="modal-backdrop">
          <section
            className="dialog export-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="正在导出视频"
          >
            <h2>正在导出视频</h2>
            <p>
              {nativeExport
                ? 'Safari 兼容导出会按视频时长录制，请保持页面在前台。完成后将检查文件能否播放。'
                : '请保持页面打开，完成后会保存 MP4 文件。'}
            </p>
            <progress value={progress} max="100" />
            <div>
              <span>{progress}%</span>
              <button onClick={() => abortExport.current?.abort()}>
                取消导出
              </button>
            </div>
          </section>
        </div>
      )}
      {capture && (
        <div className="modal-backdrop">
          <section
            className="dialog capture-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="截图预览"
          >
            <div className="dialog-heading">
              <h2>截图预览</h2>
              <button
                aria-label="关闭截图预览"
                onClick={() => setCapture(null)}
              >
                <Icon name="close" />
              </button>
            </div>
            <img src={capture} alt="当前预览画面的截图" />
            <button
              className="primary"
              onClick={() =>
                downloadURL(capture, `WebAV-frame-${Date.now()}.png`)
              }
            >
              <Icon name="download" />
              下载图片
            </button>
          </section>
        </div>
      )}
      {help && (
        <div className="modal-backdrop">
          <section
            className="dialog help-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="操作指南"
          >
            <div className="dialog-heading">
              <h2>操作指南</h2>
              <button aria-label="关闭操作指南" onClick={() => setHelp(false)}>
                <Icon name="close" />
              </button>
            </div>
            <ol>
              <li>导入本地素材，或点击示例视频、音频、图片。</li>
              <li>在预览区拖动、缩放、旋转素材；右侧可输入精确数值。</li>
              <li>
                添加文字后，在右侧修改内容、字号与颜色；双击文字可聚焦编辑框。
              </li>
              <li>
                在时间轴拖动片段修改开始时间，拖动右边缘调整时长；将播放头移到片段中间进行分割。
              </li>
              <li>
                预览后点击“导出 MP4”。项目仅保留在当前页面，刷新前请先导出。
              </li>
            </ol>
            <p>
              建议通过 localhost 或 HTTPS
              打开。导入格式和导出编码取决于浏览器支持。
            </p>
          </section>
        </div>
      )}
    </div>
  );
}

createRoot(document.getElementById('app')!).render(<App />);
