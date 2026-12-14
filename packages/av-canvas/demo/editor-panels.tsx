import React, { useEffect, useState } from 'react';
import { EditorItem, kindNames, MediaKind, TextStyle } from './editor-session';

export function Icon({ name, size = 16 }: { name: string; size?: number }) {
  const paths: Record<string, React.ReactNode> = {
    video: (
      <>
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <path d="m10 8 6 4-6 4Z" />
      </>
    ),
    audio: (
      <>
        <path d="M9 18V5l12-2v13M9 8l12-2" />
        <ellipse cx="6" cy="18" rx="3" ry="3" />
        <ellipse cx="18" cy="16" rx="3" ry="3" />
      </>
    ),
    image: (
      <>
        <rect x="3" y="3" width="18" height="18" rx="2" />
        <circle cx="8" cy="8" r="1" />
        <path d="m3 17 6-6 4 4 3-3 5 5" />
      </>
    ),
    text: (
      <>
        <path d="M4 5h16M12 5v15M8 20h8M4 5v3M20 5v3" />
      </>
    ),
    upload: (
      <>
        <path d="M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5" />
      </>
    ),
    download: (
      <>
        <path d="M12 3v13m-5-5 5 5 5-5M4 17v4h16v-4" />
      </>
    ),
    play: <path d="m8 4 12 8-12 8Z" />,
    pause: (
      <>
        <path d="M8 4v16M16 4v16" />
      </>
    ),
    start: (
      <>
        <path d="M5 5v14m14-14L8 12l11 7Z" />
      </>
    ),
    end: (
      <>
        <path d="M19 5v14M5 5l11 7-11 7Z" />
      </>
    ),
    split: (
      <>
        <circle cx="5" cy="5" r="3" />
        <circle cx="5" cy="19" r="3" />
        <path d="m7 7 14 14M7 17 21 3" />
      </>
    ),
    copy: (
      <>
        <rect x="8" y="8" width="13" height="13" rx="2" />
        <path d="M16 8V3H3v13h5" />
      </>
    ),
    trash: (
      <>
        <path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7" />
      </>
    ),
    capture: (
      <>
        <rect x="3" y="5" width="18" height="15" rx="2" />
        <circle cx="12" cy="12" r="4" />
        <path d="m8 5 1-3h6l1 3" />
      </>
    ),
    expand: <path d="M8 3H3v5m13-5h5v5M3 16v5h5m8 0h5v-5" />,
    plus: <path d="M12 4v16M4 12h16" />,
    search: (
      <>
        <circle cx="10" cy="10" r="6" />
        <path d="m15 15 6 6" />
      </>
    ),
    close: <path d="m5 5 14 14M19 5 5 19" />,
    layers: (
      <>
        <path d="m12 3 10 5-10 5L2 8Zm-10 9 10 5 10-5M2 16l10 5 10-5" />
      </>
    ),
  };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name] ?? paths.video}
    </svg>
  );
}

export function NumberField({
  label,
  value,
  min,
  max,
  step = 1,
  unit,
  onChange,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  onChange: (value: number) => void;
}) {
  const [draft, setDraft] = useState(String(Number(value.toFixed(2))));
  useEffect(() => setDraft(String(Number(value.toFixed(2)))), [value]);
  function commit() {
    if (draft.trim() === '' || !Number.isFinite(Number(draft))) {
      setDraft(String(Number(value.toFixed(2))));
      return;
    }
    const next = Math.min(
      max ?? Infinity,
      Math.max(min ?? -Infinity, Number(draft)),
    );
    onChange(next);
    setDraft(String(Number(next.toFixed(2))));
  }
  return (
    <label className="number-field">
      <span>{label}</span>
      <div>
        <input
          aria-label={label}
          type="number"
          value={draft}
          min={min}
          max={max}
          step={step}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur();
          }}
        />
        <span className="field-unit">{unit}</span>
      </div>
    </label>
  );
}

export function TextControls({
  text,
  onChange,
}: {
  text: TextStyle;
  onChange: (text: TextStyle) => void;
}) {
  const [draft, setDraft] = useState(text);
  function update(value: Partial<TextStyle>) {
    const next = { ...draft, ...value };
    setDraft(next);
    onChange(next);
  }
  return (
    <section className="property-group text-properties">
      <h3>文字内容</h3>
      <textarea
        aria-label="文字内容"
        value={draft.content}
        maxLength={2000}
        rows={4}
        onChange={(event) => update({ content: event.target.value })}
      />
      <div className="property-grid">
        <NumberField
          label="字号"
          value={draft.size}
          min={12}
          max={240}
          unit="px"
          onChange={(size) => update({ size })}
        />
        <label className="color-field">
          <span>颜色</span>
          <input
            aria-label="文字颜色"
            type="color"
            value={draft.color}
            onChange={(event) => update({ color: event.target.value })}
          />
        </label>
      </div>
      <p className="field-hint">修改后实时更新，支持换行。</p>
    </section>
  );
}

export function Inspector({
  item,
  locked,
  onTextChange,
  onTimingChange,
  onRefresh,
}: {
  item?: EditorItem;
  locked: boolean;
  onTextChange: (id: string, text: TextStyle) => void;
  onTimingChange: (id: string, start: number, duration: number) => void;
  onRefresh: () => void;
}) {
  const [, refresh] = useState(0);
  useEffect(
    () => item?.sprite.on('propsChange', () => refresh((count) => count + 1)),
    [item?.sprite],
  );
  if (!item)
    return (
      <aside className="inspector panel">
        <div className="panel-heading">素材属性</div>
        <div className="inspector-empty">
          <Icon name="layers" size={28} />
          <p>选择一个素材</p>
          <span>
            在预览区或时间轴中选中素材，
            <br />
            即可调整位置、时间与文字内容。
          </span>
        </div>
      </aside>
    );
  const { sprite } = item;
  function rect(key: 'x' | 'y' | 'w' | 'h' | 'angle', value: number) {
    sprite.rect[key] = key === 'angle' ? (value * Math.PI) / 180 : value;
    onRefresh();
  }
  return (
    <aside className="inspector panel">
      <div className="panel-heading">
        素材属性<span>{kindNames[item.kind]}</span>
      </div>
      <div className="inspector-scroll">
        <div className="selected-source">
          <small>当前素材</small>
          <strong title={item.name}>{item.name}</strong>
        </div>
        <fieldset disabled={locked}>
          {item.text && (
            <TextControls
              key={item.id}
              text={item.text}
              onChange={(text) => onTextChange(item.id, text)}
            />
          )}
          {item.kind !== 'audio' && (
            <>
              <section className="property-group">
                <h3>位置与大小</h3>
                <div className="property-grid">
                  <NumberField
                    label="X"
                    value={sprite.rect.x}
                    onChange={(value) => rect('x', value)}
                  />
                  <NumberField
                    label="Y"
                    value={sprite.rect.y}
                    onChange={(value) => rect('y', value)}
                  />
                  <NumberField
                    label="宽"
                    value={sprite.rect.w}
                    min={1}
                    onChange={(value) => rect('w', value)}
                  />
                  <NumberField
                    label="高"
                    value={sprite.rect.h}
                    min={1}
                    onChange={(value) => rect('h', value)}
                  />
                </div>
                <NumberField
                  label="旋转"
                  value={(sprite.rect.angle * 180) / Math.PI}
                  unit="°"
                  onChange={(value) => rect('angle', value)}
                />
              </section>
              <section className="property-group">
                <h3>混合</h3>
                <label className="range-field">
                  <span>不透明度</span>
                  <input
                    aria-label="不透明度"
                    type="range"
                    min="0"
                    max="100"
                    value={Math.round(sprite.opacity * 100)}
                    onChange={(event) => {
                      sprite.opacity = Number(event.target.value) / 100;
                      onRefresh();
                    }}
                  />
                  <output>{Math.round(sprite.opacity * 100)}%</output>
                </label>
              </section>
            </>
          )}
          <section className="property-group">
            <h3>时间</h3>
            <div className="property-grid">
              <NumberField
                label="开始"
                value={sprite.time.offset / 1e6}
                min={0}
                step={0.1}
                unit="秒"
                onChange={(value) =>
                  onTimingChange(item.id, value, sprite.time.duration / 1e6)
                }
              />
              <NumberField
                label="时长"
                value={sprite.time.duration / 1e6}
                min={0.1}
                max={item.sourceDuration / sprite.time.playbackRate / 1e6}
                step={0.1}
                unit="秒"
                onChange={(value) =>
                  onTimingChange(item.id, sprite.time.offset / 1e6, value)
                }
              />
            </div>
            <p className="field-hint">输入后按 Enter 或点击空白处应用。</p>
          </section>
        </fieldset>
      </div>
    </aside>
  );
}

export type LibraryFilter = 'all' | MediaKind;
export function MediaLibrary({
  items,
  selectedId,
  filter,
  onSelect,
  onImport,
  onExample,
  onAddText,
  locked,
}: {
  items: EditorItem[];
  selectedId: string | null;
  filter: LibraryFilter;
  onSelect: (id: string) => void;
  onImport: () => void;
  onExample: (kind: Exclude<MediaKind, 'text'>) => void;
  onAddText: () => void;
  locked: boolean;
}) {
  const [search, setSearch] = useState('');
  const visible = items.filter(
    (item) =>
      (filter === 'all' || item.kind === filter) &&
      item.name.toLowerCase().includes(search.toLowerCase()),
  );
  return (
    <aside className="media-library panel">
      <div className="panel-heading">
        {filter === 'all' ? '素材' : kindNames[filter]}
        <span>{visible.length}</span>
      </div>
      <div className="library-body">
        <button
          className="primary import-button"
          disabled={locked}
          onClick={filter === 'text' ? onAddText : onImport}
        >
          <Icon name={filter === 'text' ? 'plus' : 'upload'} />
          {filter === 'text' ? '添加文字' : '导入素材'}
        </button>
        <label className="search-field">
          <Icon name="search" size={14} />
          <input
            type="search"
            aria-label="搜索素材"
            placeholder="搜索素材"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <p className="library-hint">点击素材，在右侧调整属性</p>
        <div className="library-list">
          {visible.map((item) => (
            <button
              key={item.id}
              disabled={locked}
              className={`media-item ${selectedId === item.id ? 'is-selected' : ''}`}
              onClick={() => onSelect(item.id)}
            >
              <div className={`media-thumbnail kind-${item.kind}`}>
                {item.text ? (
                  <span>{item.text.content || '空白文字'}</span>
                ) : (
                  <Icon name={item.kind} size={28} />
                )}
                <small>{(item.sprite.time.duration / 1e6).toFixed(1)}s</small>
              </div>
              <strong title={item.name}>{item.name}</strong>
              <span>{kindNames[item.kind]}</span>
            </button>
          ))}
        </div>
        {visible.length === 0 && (
          <div className="library-empty">
            <Icon name={filter === 'all' ? 'video' : filter} size={30} />
            <p>{search ? '没有匹配的素材' : '还没有素材'}</p>
            <span>
              {filter === 'text'
                ? '添加文字后可在右侧编辑'
                : '导入本地文件，或使用下方示例'}
            </span>
          </div>
        )}
      </div>
      <div className="example-section">
        <h3>示例素材</h3>
        <div>
          {(['video', 'audio', 'image'] as const).map((kind) => (
            <button
              key={kind}
              disabled={locked}
              onClick={() => onExample(kind)}
            >
              <Icon name={kind} size={14} />
              {kindNames[kind]}
            </button>
          ))}
        </div>
      </div>
    </aside>
  );
}
