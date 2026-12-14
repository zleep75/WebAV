import {
  AudioClip,
  ImgClip,
  MP4Clip,
  VisibleSprite,
  renderTxt2ImgBitmap,
} from '@webav/av-cliper';
import { AVCanvas } from '../src';

export type MediaKind = 'video' | 'audio' | 'image' | 'text';
export type TextStyle = { content: string; size: number; color: string };
export type EditorItem = {
  id: string;
  kind: MediaKind;
  name: string;
  sprite: VisibleSprite;
  text?: TextStyle;
  naturalWidth: number;
  naturalHeight: number;
  sourceDuration: number;
};
export type EditorSnapshot = { items: EditorItem[]; selectedId: string | null };
export const kindNames: Record<MediaKind, string> = {
  video: '视频',
  audio: '音频',
  image: '图片',
  text: '文字',
};
export const trackKinds: MediaKind[] = ['video', 'audio', 'image', 'text'];

// Text stays editable in the editor model. Only its rendered sprite is replaced.
async function textSprite(style: TextStyle) {
  const bitmap = await renderTxt2ImgBitmap(
    style.content || ' ',
    `font: ${style.size}px/1.3 sans-serif; color: ${style.color}; padding: 4px; white-space: pre;`,
  );
  const sprite = new VisibleSprite(new ImgClip(bitmap));
  await sprite.ready;
  return sprite;
}

export class EditorSession {
  items: EditorItem[] = [];
  selectedId: string | null = null;
  time = 0;
  private disposed = false;
  private textRevisions = new Map<string, number>();
  private pendingText = new Set<Promise<void>>();
  private unsubscribe: () => void;

  constructor(
    public canvas: AVCanvas,
    private onChange: (snapshot: EditorSnapshot) => void,
  ) {
    this.unsubscribe = canvas.on('activeSpriteChange', (sprite) => {
      this.selectedId =
        this.items.find((item) => item.sprite === sprite)?.id ?? null;
      this.publish();
    });
  }

  publish() {
    if (!this.disposed)
      this.onChange({ items: [...this.items], selectedId: this.selectedId });
  }

  get duration() {
    return Math.max(
      0,
      ...this.items.map(
        ({ sprite }) => (sprite.time.offset + sprite.time.duration) / 1e6,
      ),
    );
  }

  async seek(time: number) {
    this.time = Math.max(0, Math.min(time, this.duration));
    await this.canvas.previewFrame(this.time * 1e6);
  }

  async select(id: string) {
    const item = this.items.find((entry) => entry.id === id);
    if (!item) return;
    const { offset, duration } = item.sprite.time;
    if (this.time * 1e6 < offset || this.time * 1e6 >= offset + duration)
      await this.seek(offset / 1e6);
    this.selectedId = id;
    this.canvas.activeSprite = item.sprite;
    this.publish();
  }

  private async append(
    sprite: VisibleSprite,
    kind: MediaKind,
    name: string,
    text?: TextStyle,
  ) {
    await sprite.ready;
    if (this.disposed) {
      sprite.destroy();
      return;
    }
    const sourceDuration = sprite.time.duration;
    if (!Number.isFinite(sourceDuration)) sprite.time.duration = 5e6;
    sprite.time.offset = this.time * 1e6;
    // Keep imported imagery within the 1280 × 720 composition.
    if (kind !== 'audio') {
      const ratio = Math.min(1, 1280 / sprite.rect.w, 720 / sprite.rect.h);
      sprite.rect.w *= ratio;
      sprite.rect.h *= ratio;
    }
    sprite.zIndex =
      this.items.reduce((max, entry) => Math.max(max, entry.sprite.zIndex), 0) +
      1;
    const meta = await sprite.getClip().ready;
    await this.canvas.addSprite(sprite);
    const item: EditorItem = {
      id: crypto.randomUUID(),
      kind,
      name,
      sprite,
      text,
      naturalWidth: meta.width,
      naturalHeight: meta.height,
      sourceDuration,
    };
    this.items = [...this.items, item];
    await this.select(item.id);
    return item;
  }

  async addFile(file: File) {
    const suffix = file.name.split('.').pop()?.toLowerCase() ?? '';
    let kind: MediaKind;
    let sprite: VisibleSprite;
    if (
      file.type.startsWith('image/') ||
      /^(png|jpe?g|webp|gif|bmp)$/.test(suffix)
    ) {
      kind = 'image';
      sprite = new VisibleSprite(new ImgClip(await createImageBitmap(file)));
    } else if (
      file.type.startsWith('audio/') ||
      /^(mp3|wav|m4a|aac|ogg|flac)$/.test(suffix)
    ) {
      kind = 'audio';
      sprite = new VisibleSprite(new AudioClip(file.stream()));
    } else if (
      file.type.startsWith('video/') ||
      /^(mp4|mov|m4v)$/.test(suffix)
    ) {
      kind = 'video';
      sprite = new VisibleSprite(new MP4Clip(file.stream()));
    } else
      throw Error(`暂不支持导入 ${file.name}。请选择 MP4 视频、音频或图片。`);
    try {
      await this.append(sprite, kind, file.name);
    } catch (error) {
      sprite.destroy();
      throw error;
    }
  }

  async addExample(kind: Exclude<MediaKind, 'text'>) {
    const sources = {
      video: './video/bunny_0.mp4',
      audio: './audio/16kHz-1chan.mp3',
      image: './img/bunny.png',
    };
    const response = await fetch(sources[kind]);
    if (!response.ok) throw Error('示例素材加载失败');
    const blob = await response.blob();
    await this.addFile(
      new File([blob], sources[kind].split('/').pop()!, { type: blob.type }),
    );
  }

  async addText() {
    const text = { content: '输入文字', size: 64, color: '#ffffff' };
    await this.append(await textSprite(text), 'text', '输入文字', text);
  }

  updateText(id: string, text: TextStyle): Promise<void> {
    const revision = (this.textRevisions.get(id) ?? 0) + 1;
    this.textRevisions.set(id, revision);
    const task = this.replaceText(id, text, revision);
    this.pendingText.add(task);
    void task.then(
      () => this.pendingText.delete(task),
      () => this.pendingText.delete(task),
    );
    return task;
  }

  private async replaceText(id: string, text: TextStyle, revision: number) {
    const original = this.items.find((item) => item.id === id);
    if (!original?.text) return;
    const next = await textSprite(text);
    if (
      this.disposed ||
      this.textRevisions.get(id) !== revision ||
      !this.items.includes(original)
    ) {
      next.destroy();
      return;
    }
    const old = original.sprite;
    const width = next.rect.w;
    const height = next.rect.h;
    old.copyStateTo(next);
    next.rect.w = (width * old.rect.w) / original.naturalWidth;
    next.rect.h = (height * old.rect.h) / original.naturalHeight;
    await this.canvas.addSprite(next);
    if (
      this.disposed ||
      this.textRevisions.get(id) !== revision ||
      !this.items.includes(original)
    ) {
      if (!this.disposed) this.canvas.removeSprite(next);
      else next.destroy();
      return;
    }
    const wasSelected = this.selectedId === id;
    this.items = this.items.map((entry) =>
      entry.id === id
        ? {
            ...entry,
            sprite: next,
            text: { ...text },
            name: text.content.trim().split('\n')[0] || '空白文字',
            naturalWidth: width,
            naturalHeight: height,
          }
        : entry,
    );
    this.canvas.removeSprite(old);
    if (wasSelected) {
      this.selectedId = id;
      this.canvas.activeSprite = next;
    }
    await this.canvas.previewFrame(this.time * 1e6);
    this.publish();
  }

  async flushText() {
    await Promise.all([...this.pendingText]);
  }

  remove(id: string) {
    const item = this.items.find((entry) => entry.id === id);
    if (!item) return;
    this.textRevisions.delete(id);
    this.items = this.items.filter((entry) => entry !== item);
    this.canvas.removeSprite(item.sprite);
    if (this.selectedId === id) this.selectedId = null;
    this.publish();
    void this.seek(Math.min(this.time, this.duration));
  }

  setTiming(id: string, start: number, duration: number) {
    const item = this.items.find((entry) => entry.id === id);
    if (!item) return;
    item.sprite.time.offset = Math.max(0, start) * 1e6;
    item.sprite.time.duration = Math.max(
      100_000,
      Math.min(
        duration * 1e6,
        item.sourceDuration / item.sprite.time.playbackRate,
      ),
    );
    this.publish();
    void this.canvas.previewFrame(this.time * 1e6);
  }

  async split(id: string) {
    await this.flushText();
    const item = this.items.find((entry) => entry.id === id);
    if (!item) return;
    const { sprite } = item;
    const offset = this.time * 1e6 - sprite.time.offset;
    if (offset <= 1e4 || offset >= sprite.time.duration - 1e4)
      throw Error('请先将播放头移到片段中间，再分割。');
    const clips = await sprite
      .getClip()
      .split?.(offset * sprite.time.playbackRate);
    if (!clips) throw Error('该素材不支持分割');
    const additions: EditorItem[] = [];
    try {
      for (let i = 0; i < clips.length; i++) {
        const next = new VisibleSprite(clips[i]);
        await next.ready;
        sprite.copyStateTo(next);
        next.time.offset = sprite.time.offset + (i === 0 ? 0 : offset);
        next.time.duration = i === 0 ? offset : sprite.time.duration - offset;
        await this.canvas.addSprite(next);
        additions.push({
          ...item,
          id: crypto.randomUUID(),
          sprite: next,
          text: item.text ? { ...item.text } : undefined,
          sourceDuration:
            item.kind === 'text' || item.kind === 'image'
              ? Infinity
              : (await clips[i].ready).duration,
        });
      }
    } catch (error) {
      additions.forEach((entry) => this.canvas.removeSprite(entry.sprite));
      clips.forEach((clip) => clip.destroy());
      throw error;
    }
    this.items = this.items.flatMap((entry) =>
      entry === item ? additions : [entry],
    );
    this.canvas.removeSprite(sprite);
    await this.select(additions[1].id);
    this.publish();
  }

  async duplicate(id: string) {
    await this.flushText();
    const item = this.items.find((entry) => entry.id === id);
    if (!item) return;
    const next = new VisibleSprite(await item.sprite.getClip().clone());
    await next.ready;
    item.sprite.copyStateTo(next);
    next.time.offset += next.time.duration;
    await this.canvas.addSprite(next);
    const copy = {
      ...item,
      id: crypto.randomUUID(),
      sprite: next,
      text: item.text ? { ...item.text } : undefined,
    };
    this.items = [...this.items, copy];
    await this.select(copy.id);
  }

  dispose() {
    this.disposed = true;
    this.unsubscribe();
    this.canvas.destroy();
  }
}

export function timecode(seconds: number) {
  const value = Math.max(0, seconds);
  return `${Math.floor(value / 60)
    .toString()
    .padStart(2, '0')}:${Math.floor(value % 60)
    .toString()
    .padStart(2, '0')}.${Math.floor((value % 1) * 100)
    .toString()
    .padStart(2, '0')}`;
}

export function downloadURL(url: string, name: string) {
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

// The picker is requested immediately within the click gesture. Safari uses a Blob download.
export async function exportWriter(): Promise<WritableStream<Uint8Array>> {
  const name = `WebAV-export-${Date.now()}.mp4`;
  if (typeof window.showSaveFilePicker === 'function') {
    const handle = await window.showSaveFilePicker({
      suggestedName: name,
      types: [{ description: 'MP4 视频', accept: { 'video/mp4': ['.mp4'] } }],
    });
    return handle.createWritable();
  }
  let chunks: Uint8Array[] = [];
  return new WritableStream<Uint8Array>({
    write(chunk) {
      chunks.push(chunk.slice());
    },
    close() {
      const url = URL.createObjectURL(new Blob(chunks, { type: 'video/mp4' }));
      chunks = [];
      downloadURL(url, name);
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    },
    abort() {
      chunks = [];
    },
  });
}
