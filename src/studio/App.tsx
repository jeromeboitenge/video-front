import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { ArrowDown, ArrowLeftRight, ArrowUp, AudioLines, Blend, Brush, CircleDashed, Hand, Lasso, PaintBucket, Pipette, RotateCcw, SquareDashed, Wand, Eraser, FlipHorizontal2, FlipVertical2, Move, Building2, Captions, ChevronDown, CircleHelp, Clapperboard, Cloud, Command, Copy, Download, Eye, EyeOff, Film, FolderOpen, Frame, Gauge, Image, Layers3, Lock, LockKeyhole, Magnet, Maximize2, MoreHorizontal, Music2, PanelLeftClose, Pause, Pencil, Play, Plus, Redo2, Scissors, Settings2, Shapes, Sparkles, Square, Trash2, Type, Undo2, Unlock, Upload, Volume2, WandSparkles, ZoomIn, ZoomOut } from 'lucide-react';
import { BLEND_MODES, CANVAS_PRESETS, FONT_FAMILIES, type ShapeKind, type TimelineElement, clipDurationAtSpeed, clipSourceTimeAt, clipTransformAt, clipTransformStyle, formatTime, FRAME_RATE_PRESETS, makeProject, MAX_CANVAS_DIMENSION, MAX_CANVAS_PIXELS, MAX_CLIP_SPEED, MIN_CLIP_SPEED, parseProjectDocument, type ClipKeyframe, type ImageLayer, type TransitionStyle, type MediaAsset, type ProjectDocument, type TextOverlay, type TimelineClip, type ToolId, type Track } from './model';
import { defaultColorAdjustment, effectRegistry, effectStyle, type AppliedEffect, type ColorAdjustment, type EffectId } from './effects';
import { audioGainAt, renderEditedImage, renderProjectVideo, supportedVideoFormats, type ImageExportType, type VideoExportFormat } from './export';
import { clipMotionAt, clipMotionStyle, textMotionAt } from './motion';
import { createBlankLayerBlob, defaultBrush, type BrushSettings } from './paint';
import { PaintLayerCanvas } from './PaintLayerCanvas';
import { ImageToolSurface, SelectionOutline, type SurfaceTool } from './ImageToolSurface';
import { LayerAdjustFields, LayerStyleFields } from './LayerFxPanel';
import { hasLayerFx, layerFilter } from './layerStyle';
import { apply as applyAffine, bucketFill, canvasBlob, clearPixels, combineMasks, copyPixels, drawGradient, fillPixels, floodRegion, fullMask, invert as invertAffine, invertMask, layerImageToFrame, loadCanvas, maskBounds, maskFromShape, maskToImageSpace, regionToFrameMask, rgbToHex, type SelectionMode, type SelectionShape } from './raster';
import { defaultShape, defaultText, drawVectorLayer, shapeLabels } from './elements';
import { ElementsLayer, ElementsPanel, ShapePicker, ShapeStyleFields, TextSpecFields, VectorLayerSvg } from './ElementsView';
import { ApiError, authenticate, createCloudProjectVersion, deleteCloudMedia, deleteCloudProject, getCloudMediaContent, getCloudProject, getCurrentUser, listCloudMedia, listCloudProjectVersions, listCloudProjects, restoreCloudProjectVersion, saveCloudProject, uploadCloudMedia, type CloudMedia, type CloudProject, type CloudProjectVersion } from './api';
import { readMedia, storeMedia } from './mediaStore';
import { decodeAudioWaveform, waveformPeaksForClip, type AudioWaveform } from './waveform';
import { CreativeToolsPanel } from './CreativeToolsPanel';
import { AdminPanel, OrganizationRequestForm, SupportTicketForm } from './AdminPanel';
import './export.css';

const tools: { id: ToolId; label: string; icon: typeof Film }[] = [
  { id: 'media', label: 'Media', icon: Film }, { id: 'image', label: 'Image Studio', icon: Image }, { id: 'audio', label: 'Audio', icon: AudioLines }, { id: 'text', label: 'Text', icon: Type },
  { id: 'captions', label: 'Captions', icon: Captions }, { id: 'elements', label: 'Elements', icon: Shapes }, { id: 'effects', label: 'Effects', icon: Sparkles },
  { id: 'transitions', label: 'Transitions', icon: Layers3 }, { id: 'ai', label: 'AI studio', icon: WandSparkles },
];
const cloudProjectKey = (userId: string, localProjectId: string) => `frameforge:cloud-project:${userId}:${localProjectId}`;
const cloudRevisionKey = (userId: string, localProjectId: string) => `frameforge:cloud-revision:${userId}:${localProjectId}`;
const colorAdjustmentControls: { field: keyof ColorAdjustment; label: string }[] = [
  { field: 'exposure', label: 'Exposure' },
  { field: 'contrast', label: 'Contrast' },
  { field: 'saturation', label: 'Saturation' },
  { field: 'temperature', label: 'Temperature' },
  { field: 'tint', label: 'Tint' },
];

type TimelinePreviewItem = {
  clip: TimelineClip;
  asset: MediaAsset;
  track: ProjectDocument['tracks'][number];
  trackIndex: number;
};

type TimelineDrag = {
  clipId: string;
  mode: 'move' | 'trim-start' | 'trim-end';
  originX: number;
  secondsPerPixel: number;
  fps: number;
  originalClip: TimelineClip;
  originalProject: ProjectDocument;
  changed: boolean;
  snapPoints: number[];
  snapTolerance: number;
  snapEnabled: boolean;
};

type ImageLayerDrag = {
  layerId: string;
  startX: number;
  startY: number;
  width: number;
  height: number;
  originalX: number;
  originalY: number;
  originalProject: ProjectDocument;
  changed: boolean;
};

type ImageLayerResize = {
  layerId: string;
  centerX: number;
  centerY: number;
  startDistance: number;
  originalScale: number;
  originalProject: ProjectDocument;
  changed: boolean;
};

function TimelineComposition({ items, mediaUrls, effects, colorAdjustments, overlays, playhead, selectedOverlayId, onSelectOverlay, onMediaElement, onMediaMetadata, canvasWidth, canvasHeight, children, activeElements = 0 }: {
  children?: ReactNode;
  activeElements?: number;
  canvasWidth: number;
  canvasHeight: number;
  items: TimelinePreviewItem[];
  mediaUrls: Record<string, string>;
  effects: AppliedEffect[];
  colorAdjustments: Record<string, ColorAdjustment>;
  overlays: TextOverlay[];
  playhead: number;
  selectedOverlayId: string | null;
  onSelectOverlay: (id: string) => void;
  onMediaElement: (clipId: string, element: HTMLMediaElement | null) => void;
  onMediaMetadata: (clipId: string, duration: number) => void;
}) {
  const visuals = items.filter(({ asset, track }) => track.kind === 'video' && !track.hidden && asset.kind !== 'audio');
  const hasGraphics = activeElements > 0 || overlays.some((overlay) => playhead >= overlay.start && playhead < overlay.start + overlay.duration);
  const frameRef = useRef<HTMLDivElement>(null);
  const frameWidth = frameRef.current?.clientWidth || 320;
  const frameHeight = frameRef.current?.clientHeight || 568;
  return <div className="timeline-composition" data-testid="timeline-composition" ref={frameRef}>
    {visuals.map(({ clip, asset }) => {
      const url = mediaUrls[asset.id];
      const style = effectStyle(effects, asset.id, colorAdjustments[asset.id]);
      const motion = clipMotionStyle(clipMotionAt(clip, playhead), frameWidth);
      const filter = `${style.filter ?? ''}${motion.filterSuffix}`.trim() || undefined;
      const mediaTransform = clipTransformStyle(clip, playhead - clip.start, canvasWidth, canvasHeight);
      return <div className="timeline-composition-layer" key={clip.id} data-clip-id={clip.id} aria-label={asset.name} style={{ opacity: motion.opacity, transform: motion.transform, clipPath: motion.clipPath }}>
        {url && asset.kind === 'video' && <video ref={(element) => onMediaElement(clip.id, element)} src={url} style={{ filter, transform: mediaTransform }} playsInline preload="auto" muted onLoadedMetadata={(event) => onMediaMetadata(clip.id, event.currentTarget.duration)}/>}
        {url && asset.kind === 'image' && <img src={url} alt={asset.name} style={{ filter, transform: mediaTransform }}/>}
        {!url && <div className="timeline-media-unavailable">{asset.name}</div>}
        {style.vignette > 0 && <span className="timeline-media-vignette" style={{ background: `radial-gradient(ellipse at center, transparent 38%, rgba(0,0,0,${style.vignette * 0.78}) 100%)` }}/>}
      </div>;
    })}
    {!visuals.length && !hasGraphics && <div className="timeline-composition-empty">No visual clip at this time</div>}
    {children}
    {overlays.filter((overlay) => playhead >= overlay.start && playhead < overlay.start + overlay.duration).map((overlay) => {
      const textMotion = textMotionAt(overlay, playhead);
      const animated = textMotion.offsetY !== 0 || textMotion.scale !== 1;
      const transform = animated ? `${overlay.position === 'center' ? 'translateY(-50%) ' : ''}translateY(${textMotion.offsetY * frameHeight}px) scale(${textMotion.scale})` : undefined;
      return textMotion.visibleText ? <div key={overlay.id} className={`timeline-text-overlay ${overlay.kind} position-${overlay.position} ${selectedOverlayId === overlay.id ? 'overlay-selected' : ''}`} onClick={(event) => { event.stopPropagation(); onSelectOverlay(overlay.id); }} style={{ opacity: textMotion.opacity, transform, color: overlay.color, fontSize: `${Math.max(12, overlay.fontSize * 0.28)}px`, fontFamily: overlay.fontFamily ?? 'Manrope', fontWeight: overlay.fontWeight ?? 'bold', fontStyle: overlay.italic ? 'italic' : 'normal', textAlign: overlay.align ?? 'center', WebkitTextStroke: `${overlay.outlineWidth ?? 0}px ${overlay.outlineColor ?? '#111111'}` }}>{textMotion.visibleText}</div> : null;
    })}
    {items.filter(({ track, asset }) => track.kind === 'audio' && (asset.kind === 'audio' || asset.kind === 'video')).map(({ clip, asset }) => {
      const url = mediaUrls[asset.id];
      return url ? <audio key={clip.id} ref={(element) => onMediaElement(clip.id, element)} src={url} preload="auto" onLoadedMetadata={(event) => onMediaMetadata(clip.id, event.currentTarget.duration)}/> : null;
    })}
  </div>;
}

function canvasPresetId(width: number, height: number): string {
  return CANVAS_PRESETS.find((preset) => preset.width === width && preset.height === height)?.id ?? 'custom';
}

function TimelineClipWaveform({ waveform, clip, assetName }: { waveform: AudioWaveform | null | undefined; clip: TimelineClip; assetName: string }) {
  if (waveform === undefined) return <span className="clip-wave" role="img" aria-label={`Loading waveform for ${assetName}`}><span className="clip-wave-status">Loading waveform</span></span>;
  if (waveform === null) return <span className="clip-wave clip-wave-error" role="img" aria-label={`Waveform unavailable for ${assetName}`}><span className="clip-wave-status">Waveform unavailable</span></span>;
  return <span className="clip-wave" role="img" aria-label={`Waveform for ${assetName}`}>
    {waveformPeaksForClip(waveform, clip).map((peak, index) => <i key={index} data-testid="waveform-bar" style={{ height: `${Math.max(2, peak * 15)}px` }}/>)}
  </span>;
}

export default function App() {
  const [project, setProject] = useState<ProjectDocument>(() => {
    try {
      const previous = localStorage.getItem('frameforge:last-project');
      if (!previous) return makeProject();
      return parseProjectDocument(JSON.parse(previous));
    } catch { return makeProject(); }
  });
  const safeMarginsEnabled = project.settings.safeMargins !== false;
  const [activeTool, setActiveTool] = useState<ToolId>('media');
  const [playing, setPlaying] = useState(false);
  const [playhead, setPlayhead] = useState(0);
  const [previewMode, setPreviewMode] = useState<'asset' | 'timeline'>(() => project.clips.length ? 'timeline' : 'asset');
  const [previewMuted, setPreviewMuted] = useState(false);
  const [canvasZoom, setCanvasZoom] = useState(1);
  const [timelineZoom, setTimelineZoom] = useState(1);
  const [timelineSnapEnabled, setTimelineSnapEnabled] = useState(true);
  const [notice, setNotice] = useState('');
  const [mediaUrls, setMediaUrls] = useState<Record<string, string>>({});
  const [audioWaveforms, setAudioWaveforms] = useState<Record<string, AudioWaveform | null>>({});
  const [loadingAssetId, setLoadingAssetId] = useState<string | null>(null);
  const [importingMedia, setImportingMedia] = useState(false);
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);
  const [mediaLibraryTab, setMediaLibraryTab] = useState<'project' | 'cloud'>('project');
  const [cloudMedia, setCloudMedia] = useState<CloudMedia[]>([]);
  const [cloudMediaLoading, setCloudMediaLoading] = useState(false);
  const [cloudMediaError, setCloudMediaError] = useState('');
  const [cloudMediaReload, setCloudMediaReload] = useState(0);
  const [addingCloudMediaId, setAddingCloudMediaId] = useState('');
  const [selectedImageLayerId, setSelectedImageLayerId] = useState<string | null>(null);
  const [imageTool, setImageTool] = useState<'move' | 'brush' | 'eraser' | SurfaceTool>('move');
  const [selection, setSelection] = useState<HTMLCanvasElement | null>(null);
  const [backgroundColor, setBackgroundColor] = useState('#ffffff');
  const [fillTolerance, setFillTolerance] = useState(32);
  const [fillContiguous, setFillContiguous] = useState(true);
  const [gradientKind, setGradientKind] = useState<'linear' | 'radial'>('linear');
  const [canvasPan, setCanvasPan] = useState({ x: 0, y: 0 });
  const [compositionWidth, setCompositionWidth] = useState(320);
  const compositionRef = useRef<HTMLDivElement | null>(null);
  const [pixelBusy, setPixelBusy] = useState(false);
  const [selectedElementId, setSelectedElementId] = useState<string | null>(null);
  const [shapePickerOpen, setShapePickerOpen] = useState(false);
  const liveEditOrigin = useRef<ProjectDocument | null>(null);
  const graphicDrag = useRef<{ type: 'overlay' | 'element'; id: string; mode: 'move' | 'trim-start' | 'trim-end'; originX: number; secondsPerPixel: number; start: number; duration: number; origin: ProjectDocument; changed: boolean } | null>(null);
  const [brush, setBrush] = useState<BrushSettings>(defaultBrush);
  const [imageExportType, setImageExportType] = useState<ImageExportType>('image/png');
  const [videoFormats] = useState<VideoExportFormat[]>(() => supportedVideoFormats());
  const [videoFormat, setVideoFormat] = useState<VideoExportFormat>(() => supportedVideoFormats().includes('mp4') ? 'mp4' : 'webm');
  const [videoQuality, setVideoQuality] = useState<'standard' | 'high' | 'max'>('high');
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [selectedTextOverlayId, setSelectedTextOverlayId] = useState<string | null>(null);
  const [trackManagerOpen, setTrackManagerOpen] = useState(false);
  const [trackNames, setTrackNames] = useState<Record<string, string>>({});
  const [accountOpen, setAccountOpen] = useState(false);
  const [organizationRequestOpen, setOrganizationRequestOpen] = useState(false);
  const [supportTicketOpen, setSupportTicketOpen] = useState(false);
  const [projectMenuOpen, setProjectMenuOpen] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [currentUser, setCurrentUser] = useState<{ id: string; email: string; is_admin: boolean } | null>(() => {
    try {
      const user = JSON.parse(sessionStorage.getItem('frameforge:user') ?? 'null') as { id?: unknown; email?: unknown } | null;
      return user && typeof user.id === 'string' && typeof user.email === 'string' ? { id: user.id, email: user.email, is_admin: false } : null;
    } catch { return null; }
  });
  const [adminPanelOpen, setAdminPanelOpen] = useState(false);
  const [cloudProjectId, setCloudProjectId] = useState(() => {
    try { const user = JSON.parse(sessionStorage.getItem('frameforge:user') ?? 'null') as { id?: string } | null; return user?.id ? localStorage.getItem(cloudProjectKey(user.id, project.project.id)) ?? '' : ''; } catch { return ''; }
  });
  const [cloudProjectRevision, setCloudProjectRevision] = useState<number | null>(() => {
    try {
      const user = JSON.parse(sessionStorage.getItem('frameforge:user') ?? 'null') as { id?: string } | null;
      const revision = user?.id ? Number(localStorage.getItem(cloudRevisionKey(user.id, project.project.id))) : NaN;
      return Number.isInteger(revision) && revision > 0 ? revision : null;
    } catch { return null; }
  });
  const [cloudConflict, setCloudConflict] = useState('');
  const [resolvingCloudConflict, setResolvingCloudConflict] = useState(false);
  const [cloudProjects, setCloudProjects] = useState<CloudProject[]>([]);
  const [cloudVersions, setCloudVersions] = useState<CloudProjectVersion[]>([]);
  const [cloudVersionsLoading, setCloudVersionsLoading] = useState(false);
  const [cloudVersionsError, setCloudVersionsError] = useState('');
  const [cloudProjectsLoading, setCloudProjectsLoading] = useState(false);
  const [cloudProjectsError, setCloudProjectsError] = useState('');
  const [openingCloudProjectId, setOpeningCloudProjectId] = useState('');
  const [deletingCloudProjectId, setDeletingCloudProjectId] = useState('');
  const [deletingLocalProjectId, setDeletingLocalProjectId] = useState('');
  const [deletingCloudMediaId, setDeletingCloudMediaId] = useState('');
  const [savingVersion, setSavingVersion] = useState(false);
  const [restoringVersionId, setRestoringVersionId] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');
  const [exportOpen, setExportOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportingImage, setExportingImage] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [exportError, setExportError] = useState('');
  const [localProjects, setLocalProjects] = useState<{ id: string; name: string; updatedAt: string }[]>(() => { try { return JSON.parse(localStorage.getItem('frameforge:projects-index') ?? '[]'); } catch { return []; } });
  const fileRef = useRef<HTMLInputElement>(null);
  const mediaUrlMap = useRef<Record<string, string>>({});
  const timelineMediaRefs = useRef(new Map<string, HTMLMediaElement>());
  const playheadRef = useRef(playhead);
  const undoStack = useRef<ProjectDocument[]>([]);
  const redoStack = useRef<ProjectDocument[]>([]);
  const timelineDrag = useRef<TimelineDrag | null>(null);
  const imageLayerDrag = useRef<ImageLayerDrag | null>(null);
  const imageLayerResize = useRef<ImageLayerResize | null>(null);
  const exportAbort = useRef<AbortController | null>(null);
  const cloudProjectRevisionRef = useRef<number | null>(cloudProjectRevision);
  const lastSyncedCloudDocumentRef = useRef<{ id: string; document: string } | null>(null);
  const cloudSaveInFlightRef = useRef<{ key: string; localProjectId: string; promise: Promise<CloudProject> } | null>(null);
  const [saved, setSaved] = useState(true);
  const lastClipEnd = Math.max(
    project.clips.reduce((end, clip) => Math.max(end, clip.start + clip.duration), 0),
    project.textOverlays.reduce((end, overlay) => Math.max(end, overlay.start + overlay.duration), 0),
    project.elements.reduce((end, element) => Math.max(end, element.start + element.duration), 0),
  );
  const selectedElement = project.elements.find((element) => element.id === selectedElementId);
  const duration = Math.max(24, Math.ceil(lastClipEnd / 12) * 12);
  const selectedAsset = project.assets.find((asset) => asset.id === selectedAssetId);
  const selectedImageLayer = project.imageLayers.find((layer) => layer.id === selectedImageLayerId);
  const selectedClip = project.clips.find((clip) => clip.id === selectedClipId);
  const selectedClipTrack = project.tracks.find((track) => track.id === selectedClip?.trackId);
  const selectedClipLocalTime = selectedClip ? Math.max(0, Math.min(selectedClip.duration, playhead - selectedClip.start)) : 0;
  const selectedVisualTransform = selectedClip ? clipTransformAt(selectedClip, selectedClipLocalTime) : { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 };
  const selectedKeyframeTime = selectedClip ? Math.min(selectedClip.duration, Math.round(selectedClipLocalTime * project.canvas.fps) / project.canvas.fps) : 0;
  const selectedKeyframe = selectedClip?.keyframes?.find((keyframe) => Math.abs(keyframe.time - selectedKeyframeTime) < 0.0001);
  const sequenceDuration = lastClipEnd;
  const activeTimelineItems = useMemo(() => {
    const assets = new Map(project.assets.map((asset) => [asset.id, asset]));
    const tracks = new Map(project.tracks.map((track, trackIndex) => [track.id, { track, trackIndex }]));
    return project.clips.flatMap((clip) => {
      const asset = assets.get(clip.assetId);
      const trackEntry = tracks.get(clip.trackId);
      if (!asset || !trackEntry || playhead < clip.start || playhead >= clip.start + clip.duration) return [];
      return [{ clip, asset, ...trackEntry }];
    }).sort((a, b) => a.trackIndex - b.trackIndex || a.clip.start - b.clip.start);
  }, [project.assets, project.clips, project.tracks, playhead]);
  const activeTimelineKey = activeTimelineItems.map(({ clip, track }) => `${clip.id}:${track.muted}:${track.hidden}:${clip.volume ?? 1}:${clip.speed ?? 1}:${clip.transitionIn ?? 0}:${clip.transitionOut ?? 0}`).join('|');
  const selectedEffects = project.effects.filter((effect) => effect.assetId === selectedAssetId);
  const selectedColorAdjustment = selectedAsset ? project.colorAdjustments[selectedAsset.id] ?? defaultColorAdjustment : defaultColorAdjustment;
  const previewEffect = selectedAsset ? effectStyle(project.effects, selectedAsset.id, selectedColorAdjustment) : { vignette: 0 };
  const activeToolInfo = tools.find((tool) => tool.id === activeTool)!;
  const rulerMarks = useMemo(() => Array.from({ length: duration / 2 + 1 }, (_, i) => i * 2), [duration]);
  const setTimelineMediaElement = useCallback((clipId: string, element: HTMLMediaElement | null) => {
    if (element) timelineMediaRefs.current.set(clipId, element);
    else timelineMediaRefs.current.delete(clipId);
  }, []);

  useEffect(() => {
    if (!sessionStorage.getItem('frameforge:access-token')) return;
    let active = true;
    void getCurrentUser().then((user) => {
      if (!active) return;
      setCurrentUser(user);
      sessionStorage.setItem('frameforge:user', JSON.stringify(user));
      if (!user.is_admin) setAdminPanelOpen(false);
    }).catch((reason: Error) => {
      if (active) {
        setCurrentUser((user) => user ? { ...user, is_admin: false } : null);
        setNotice(`Could not refresh account permissions: ${reason.message}`);
      }
    });
    return () => { active = false; };
  }, []);

  useEffect(() => { playheadRef.current = playhead; }, [playhead]);
  useEffect(() => { setSelection(null); }, [project.canvas.width, project.canvas.height]);
  // Undo/redo can remove the selected layer; like Photoshop, fall back to the top remaining layer.
  useEffect(() => {
    if (selectedImageLayerId && !project.imageLayers.some((layer) => layer.id === selectedImageLayerId)) setSelectedImageLayerId(project.imageLayers.at(-1)?.id ?? null);
  }, [project.imageLayers, selectedImageLayerId]);
  useEffect(() => {
    const element = compositionRef.current;
    if (!element) return;
    const measure = () => setCompositionWidth(element.clientWidth || 320);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [activeTool, canvasZoom]);

  useEffect(() => {
    const onPointerMove = (event: PointerEvent) => {
      const drag = timelineDrag.current;
      if (!drag) return;
      const frame = 1 / drag.fps;
      const delta = Math.round((event.clientX - drag.originX) * drag.secondsPerPixel * drag.fps) / drag.fps;
      const clip = drag.originalClip;
      const asset = drag.originalProject.assets.find((item) => item.id === clip.assetId);
      const targetLane = [...document.querySelectorAll<HTMLElement>('.track-lane')].find((lane) => {
        const bounds = lane.getBoundingClientRect();
        return event.clientY >= bounds.top && event.clientY < bounds.bottom;
      });
      const targetTrack = drag.mode === 'move' && targetLane?.dataset.trackId
        ? drag.originalProject.tracks.find((track) => track.id === targetLane.dataset.trackId)
        : undefined;
      const canMoveToTrack = !!asset && !!targetTrack && !targetTrack.locked &&
        ((asset.kind === 'video' && (targetTrack.kind === 'video' || targetTrack.kind === 'audio')) ||
          (asset.kind === 'image' && targetTrack.kind === 'video') ||
          (asset.kind === 'audio' && targetTrack.kind === 'audio'));
      let updated: TimelineClip;
      if (drag.mode === 'move') {
        let start = Math.max(0, Math.round((clip.start + delta) * drag.fps) / drag.fps);
        if (drag.snapEnabled) {
          let closest = drag.snapTolerance;
          for (const point of drag.snapPoints) {
            const startDistance = Math.abs(point - start);
            const endDistance = Math.abs(point - (start + clip.duration));
            if (startDistance <= closest) { closest = startDistance; start = Math.max(0, Math.round(point * drag.fps) / drag.fps); }
            if (endDistance <= closest) { closest = endDistance; start = Math.max(0, Math.round((point - clip.duration) * drag.fps) / drag.fps); }
          }
        }
        updated = {
          ...clip,
          trackId: canMoveToTrack ? targetTrack.id : clip.trackId,
          start,
        };
      } else if (drag.mode === 'trim-start') {
        const speed = clip.speed ?? 1;
        const trim = Math.max(-clip.sourceOffset / speed, Math.min(clip.duration - frame, delta));
        const duration = clip.duration - trim;
        updated = {
          ...clip,
          start: clip.start + trim,
          duration,
          sourceOffset: clip.sourceOffset + trim * speed,
          transitionIn: Math.min(clip.transitionIn ?? 0, duration / 2) || undefined,
          transitionOut: Math.min(clip.transitionOut ?? 0, duration / 2) || undefined,
        };
      } else {
        const duration = Math.max(frame, clip.duration + delta);
        updated = {
          ...clip,
          duration,
          transitionIn: Math.min(clip.transitionIn ?? 0, duration / 2) || undefined,
          transitionOut: Math.min(clip.transitionOut ?? 0, duration / 2) || undefined,
        };
      }
      if (updated.trackId === clip.trackId && updated.start === clip.start && updated.duration === clip.duration && updated.sourceOffset === clip.sourceOffset) return;
      drag.changed = true;
      setProject({
        ...drag.originalProject,
        clips: drag.originalProject.clips.map((item) => item.id === drag.clipId ? updated : item),
      });
      if (drag.mode !== 'trim-end') setPlayhead(updated.start);
    };
    const onPointerUp = () => {
      const drag = timelineDrag.current;
      if (!drag) return;
      if (drag.changed) {
        undoStack.current.push(drag.originalProject);
        redoStack.current = [];
        setSaved(false);
      }
      timelineDrag.current = null;
    };
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, []);

  useEffect(() => {
    if (!playing || previewMode !== 'timeline') return;
    if (sequenceDuration <= 0) {
      setPlaying(false);
      setNotice('Add a clip to the timeline before starting playback.');
      return;
    }
    const startAt = Math.min(playhead, sequenceDuration);
    let startedAt: number | undefined;
    let frame = 0;
    const tick = (now: number) => {
      startedAt ??= now;
      const time = Math.min(sequenceDuration, startAt + (now - startedAt) / 1000);
      setPlayhead(time);
      if (time >= sequenceDuration) {
        setPlaying(false);
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, previewMode, sequenceDuration]);

  useEffect(() => {
    const active = new Map(activeTimelineItems.map((item) => [item.clip.id, item]));
    const listeners: Array<{ media: HTMLMediaElement; listener: () => void }> = [];
    for (const [clipId, media] of timelineMediaRefs.current) {
      const item = active.get(clipId);
      if (!item || previewMode !== 'timeline') {
        media.pause();
        continue;
      }
      const synchronize = () => {
        const sourceTime = clipSourceTimeAt(item.clip, playheadRef.current);
        media.playbackRate = item.clip.speed ?? 1;
        if (Number.isFinite(media.duration) && Math.abs(media.currentTime - sourceTime) > (playing ? 0.75 : 0.04)) {
          media.currentTime = Math.min(sourceTime, Number.isFinite(media.duration) ? media.duration : sourceTime);
        }
        media.muted = previewMuted || item.track.muted;
        media.volume = audioGainAt(item.clip, item.track, playheadRef.current);
        if (playing) {
          void media.play().catch((error: Error) => {
            setPlaying(false);
            setNotice(`Could not play "${item.asset.name}": ${error.message}`);
          });
        } else {
          media.pause();
        }
      };
      if (media.readyState >= HTMLMediaElement.HAVE_METADATA) synchronize();
      else {
        media.addEventListener('loadedmetadata', synchronize, { once: true });
        listeners.push({ media, listener: synchronize });
      }
    }
    return () => listeners.forEach(({ media, listener }) => media.removeEventListener('loadedmetadata', listener));
  }, [activeTimelineKey, mediaUrls, playing, previewMode, previewMuted, playing ? null : playhead]);

  useEffect(() => {
    for (const item of activeTimelineItems) {
      if (item.track.kind !== 'audio' || (item.asset.kind !== 'audio' && item.asset.kind !== 'video')) continue;
      const media = timelineMediaRefs.current.get(item.clip.id);
      if (media) media.volume = audioGainAt(item.clip, item.track, playhead);
    }
  }, [activeTimelineItems, playhead]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      localStorage.setItem('frameforge:last-project', JSON.stringify(project));
      localStorage.setItem(`frameforge:${project.project.id}`, JSON.stringify(project));
      const nextIndex = [{ id: project.project.id, name: project.project.name, updatedAt: new Date().toISOString() }, ...localProjects.filter((item) => item.id !== project.project.id)];
      setLocalProjects(nextIndex); localStorage.setItem('frameforge:projects-index', JSON.stringify(nextIndex));
      setSaved(true);
    }, 600);
    return () => window.clearTimeout(timer);
  }, [project]);

  useEffect(() => {
    const clippedAssetIds = new Set(project.clips.map((clip) => clip.assetId));
    const neededAssets = project.assets.filter((asset) => asset.id === selectedAssetId || clippedAssetIds.has(asset.id) || (activeTool === 'image' && project.imageLayers.some((layer) => layer.assetId === asset.id)))
      .filter((asset) => !mediaUrlMap.current[asset.id]);
    if (!neededAssets.length) {
      setLoadingAssetId(null);
      return;
    }
    let active = true;
    const selectedIsLoading = neededAssets.some((asset) => asset.id === selectedAssetId);
    if (selectedIsLoading && selectedAssetId) setLoadingAssetId(selectedAssetId);
    void Promise.all(neededAssets.map(async (asset) => {
      try {
        const localBlob = await readMedia(asset.id);
        const blob = localBlob ?? (asset.cloudId && sessionStorage.getItem('frameforge:access-token')
          ? await getCloudMediaContent(asset.cloudId)
          : undefined);
        if (!blob) throw new Error('The original file is not available on this device.');
        if (!localBlob) await storeMedia(asset.id, blob);
        return { asset, url: URL.createObjectURL(blob) };
      } catch (error) {
        return { asset, error: (error as Error).message };
      }
    })).then((results) => {
      if (!active) {
        results.forEach((result) => { if ('url' in result && result.url) URL.revokeObjectURL(result.url); });
        return;
      }
      const restored = results.filter((result): result is { asset: MediaAsset; url: string } => 'url' in result);
      for (const result of restored) mediaUrlMap.current[result.asset.id] = result.url;
      if (restored.length) setMediaUrls({ ...mediaUrlMap.current });
      const failures = results.filter((result): result is { asset: MediaAsset; error: string } => 'error' in result);
      if (failures.length) setNotice(failures.map(({ asset, error }) => `"${asset.name}": ${error}`).join(' '));
    }).finally(() => {
      if (active && selectedIsLoading) setLoadingAssetId(null);
    });
    return () => { active = false; };
  }, [selectedAssetId, project.assets, project.clips, project.imageLayers, activeTool]);

  useEffect(() => () => { Object.values(mediaUrlMap.current).forEach(URL.revokeObjectURL); }, []);

  useEffect(() => {
    const audioTrackIds = new Set(project.tracks.filter((track) => track.kind === 'audio').map((track) => track.id));
    const audioAssetIds = new Set(project.clips
      .filter((clip) => audioTrackIds.has(clip.trackId))
      .map((clip) => clip.assetId));
    const assets = project.assets.filter((asset) =>
      asset.kind === 'audio' &&
      audioAssetIds.has(asset.id) &&
      !!mediaUrls[asset.id] &&
      audioWaveforms[asset.id] === undefined,
    );
    if (!assets.length) return;

    void (async () => {
      const results: Record<string, AudioWaveform | null> = {};
      const failures: string[] = [];
      for (const asset of assets) {
        try {
          const blob = await readMedia(asset.id);
          if (!blob) throw new Error('The original file is not available on this device.');
          results[asset.id] = await decodeAudioWaveform(blob);
        } catch (error) {
          results[asset.id] = null;
          failures.push(`${asset.name}: ${(error as Error).message}`);
        }
      }
      setAudioWaveforms((previous) => ({ ...previous, ...results }));
      if (failures.length) setNotice(`Could not create audio waveform. ${failures.join(' ')}`);
    })();
  }, [audioWaveforms, mediaUrls, project.assets, project.clips, project.tracks]);

  useEffect(() => {
    if (!sessionStorage.getItem('frameforge:access-token') || !cloudProjectId) return;
    if (cloudConflict) return;
    if (cloudProjectRevisionRef.current == null) {
      setCloudConflict('This account project has no saved revision on this device. Choose reload or keep your local version before cloud sync continues.');
      return;
    }
    if (lastSyncedCloudDocumentRef.current?.id === cloudProjectId && lastSyncedCloudDocumentRef.current.document === JSON.stringify(project)) return;
    const timer = window.setTimeout(() => {
      if (lastSyncedCloudDocumentRef.current?.id === cloudProjectId && lastSyncedCloudDocumentRef.current.document === JSON.stringify(project)) return;
      void persistCloudProject(project).catch((error: Error) => {
        if (error instanceof ApiError && error.status === 409) setCloudConflict(error.message);
        else setNotice(`Cloud save failed: ${error.message}`);
      });
    }, 1400);
    return () => window.clearTimeout(timer);
  }, [project, cloudProjectId, cloudConflict]);

  useEffect(() => {
    if (!projectMenuOpen || !currentUser) return;
    let active = true;
    setCloudProjectsLoading(true);
    setCloudProjectsError('');
    void listCloudProjects().then((items) => {
      if (active) setCloudProjects(items);
    }).catch((error: Error) => {
      if (active) setCloudProjectsError(error.message);
    }).finally(() => {
      if (active) setCloudProjectsLoading(false);
    });
    return () => { active = false; };
  }, [projectMenuOpen, currentUser]);

  useEffect(() => {
    if (!currentUser) setCloudMedia([]);
    if (activeTool !== 'media' || mediaLibraryTab !== 'cloud' || !currentUser) {
      setCloudMediaError('');
      setCloudMediaLoading(false);
      return;
    }
    let active = true;
    setCloudMediaLoading(true);
    setCloudMediaError('');
    void listCloudMedia().then((items) => {
      if (active) setCloudMedia(items);
    }).catch((error: Error) => {
      if (active) setCloudMediaError(error.message);
    }).finally(() => {
      if (active) setCloudMediaLoading(false);
    });
    return () => { active = false; };
  }, [activeTool, mediaLibraryTab, currentUser, cloudMediaReload]);

  useEffect(() => {
    if (!projectMenuOpen || !currentUser || !cloudProjectId) {
      setCloudVersions([]);
      setCloudVersionsError('');
      setCloudVersionsLoading(false);
      return;
    }
    let active = true;
    setCloudVersionsLoading(true);
    setCloudVersionsError('');
    void listCloudProjectVersions(cloudProjectId).then((versions) => {
      if (active) setCloudVersions(versions);
    }).catch((error: Error) => {
      if (active) setCloudVersionsError(error.message);
    }).finally(() => { if (active) setCloudVersionsLoading(false); });
    return () => { active = false; };
  }, [projectMenuOpen, currentUser, cloudProjectId]);

  useEffect(() => {
    if (adminPanelOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (activeTool === 'image' && handleImageShortcut(event)) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') { event.preventDefault(); event.shiftKey ? redo() : undo(); }
      else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') { event.preventDefault(); saveDraft(); }
      else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'd') {
        event.preventDefault();
        if (activeTool === 'image' && selectedImageLayerId) duplicateImageLayer(selectedImageLayerId);
        else if (activeTool === 'elements' && selectedElementId) duplicateElement(selectedElementId);
        else if ((activeTool === 'text' || activeTool === 'captions') && selectedTextOverlayId) duplicateTextOverlay(selectedTextOverlayId);
        else duplicateSelectedClip();
      }
      else if (activeTool === 'image' && selectedImageLayerId && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)
        && !(event.target instanceof HTMLInputElement) && !(event.target instanceof HTMLTextAreaElement) && !(event.target instanceof HTMLSelectElement)) {
        const layer = project.imageLayers.find((item) => item.id === selectedImageLayerId);
        if (!layer || layer.locked) return;
        event.preventDefault();
        const step = event.shiftKey ? 1 : 0.1;
        const [dx, dy] = event.key === 'ArrowLeft' ? [-step, 0] : event.key === 'ArrowRight' ? [step, 0] : event.key === 'ArrowUp' ? [0, -step] : [0, step];
        updateImageLayer(layer.id, { x: layer.x + dx, y: layer.y + dy });
      }
      else if (activeTool === 'elements' && selectedElement && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)
        && !(event.target instanceof HTMLInputElement) && !(event.target instanceof HTMLTextAreaElement) && !(event.target instanceof HTMLSelectElement)) {
        event.preventDefault();
        const step = event.shiftKey ? 10 : 1;
        const [dx, dy] = event.key === 'ArrowLeft' ? [-step, 0] : event.key === 'ArrowRight' ? [step, 0] : event.key === 'ArrowUp' ? [0, -step] : [0, step];
        updateElement({ ...selectedElement, x: selectedElement.x + dx / project.canvas.width, y: selectedElement.y + dy / project.canvas.height });
      }
      else if (activeTool === 'image' && (imageTool === 'brush' || imageTool === 'eraser') && (event.key === '[' || event.key === ']')
        && !(event.target instanceof HTMLInputElement) && !(event.target instanceof HTMLTextAreaElement)) {
        setBrush((value) => ({ ...value, size: Math.max(1, Math.min(400, Math.round(value.size * (event.key === ']' ? 1.2 : 1 / 1.2)))) }));
      }
      else if (event.code === 'Space' && !(event.target instanceof HTMLInputElement) && !(event.target instanceof HTMLTextAreaElement) && !(event.target instanceof HTMLSelectElement)) { event.preventDefault(); togglePlayback(); }
      else if (event.key.toLowerCase() === 's' && !(event.target instanceof HTMLInputElement) && !(event.target instanceof HTMLTextAreaElement) && !(event.target instanceof HTMLSelectElement)) splitSelectedClip();
      else if ((event.key === 'Delete' || event.key === 'Backspace') && !(event.target instanceof HTMLInputElement) && !(event.target instanceof HTMLTextAreaElement) && !(event.target instanceof HTMLSelectElement)) {
        if (activeTool === 'image' && selectedImageLayerId) deleteImageLayer(selectedImageLayerId);
        else if (activeTool === 'elements' && selectedElementId) removeElement(selectedElementId);
        else if ((activeTool === 'text' || activeTool === 'captions') && selectedTextOverlayId) removeTextOverlay(selectedTextOverlayId);
        else if (event.shiftKey) rippleDeleteSelectedClip();
        else deleteSelectedClip();
      }
    };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  });

  function commit(next: ProjectDocument) { undoStack.current.push(project); redoStack.current = []; setProject(next); setSaved(false); }
  function undo() { const prior = undoStack.current.pop(); if (prior) { redoStack.current.push(project); setProject(prior); setSaved(false); } }
  function redo() { const next = redoStack.current.pop(); if (next) { undoStack.current.push(project); setProject(next); setSaved(false); } }
  function rememberCloudRevision(localProjectId: string, revision: number) {
    cloudProjectRevisionRef.current = revision;
    setCloudProjectRevision(revision);
    if (currentUser) {
      try { localStorage.setItem(cloudRevisionKey(currentUser.id, localProjectId), String(revision)); }
      catch { setNotice('Project revision is active for this session but could not be saved to this device.'); }
    }
  }
  async function persistCloudProject(document: ProjectDocument, id = cloudProjectId, expectedOverride?: number) {
    const key = `${id}:${JSON.stringify(document)}`;
    const inFlight = cloudSaveInFlightRef.current;
    if (inFlight) {
      if (inFlight.key === key) return inFlight.promise;
      const completed = await inFlight.promise;
      const nextId = id || (inFlight.localProjectId === document.project.id ? completed.id : '');
      return persistCloudProject(document, nextId, expectedOverride);
    }
    const expectedRevision = id ? expectedOverride ?? cloudProjectRevisionRef.current ?? undefined : undefined;
    if (id && expectedRevision === undefined) throw new ApiError('The saved project revision is unknown. Reload the account copy or explicitly keep this local version.', 409, 'project_conflict');
    const promise = saveCloudProject(document.project.name, document, id || undefined, expectedRevision);
    cloudSaveInFlightRef.current = { key, localProjectId: document.project.id, promise };
    try {
      const remote = await promise;
      setCloudProjectId(remote.id);
      rememberCloudRevision(document.project.id, remote.revision);
      lastSyncedCloudDocumentRef.current = { id: remote.id, document: JSON.stringify(document) };
      if (currentUser) {
        try { localStorage.setItem(cloudProjectKey(currentUser.id, document.project.id), remote.id); }
        catch { setNotice('Project saved to your account, but this device could not store its account link.'); }
      }
      return remote;
    } finally {
      if (cloudSaveInFlightRef.current?.promise === promise) cloudSaveInFlightRef.current = null;
    }
  }
  function toggleSafeMargins() {
    commit({ ...project, settings: { ...project.settings, safeMargins: !safeMarginsEnabled } });
  }
  function updateImageLayer(layerId: string, patch: Partial<ImageLayer>) {
    commit({ ...project, imageLayers: project.imageLayers.map((layer) => layer.id === layerId ? { ...layer, ...patch } : layer) });
  }
  function updateLayerCrop(layerId: string, edge: 'cropLeft' | 'cropTop' | 'cropRight' | 'cropBottom', percentage: number) {
    const layer = project.imageLayers.find((item) => item.id === layerId);
    if (!layer || layer.locked) return;
    const opposite: Record<typeof edge, typeof edge> = { cropLeft: 'cropRight', cropRight: 'cropLeft', cropTop: 'cropBottom', cropBottom: 'cropTop' };
    const maximum = Math.max(0, 95 - layer[opposite[edge]] * 100);
    updateImageLayer(layerId, { [edge]: Math.min(maximum, Math.max(0, percentage)) / 100 });
  }
  function reorderImageLayer(layerId: string, direction: -1 | 1) {
    const index = project.imageLayers.findIndex((layer) => layer.id === layerId);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= project.imageLayers.length) return;
    const imageLayers = [...project.imageLayers];
    [imageLayers[index], imageLayers[target]] = [imageLayers[target], imageLayers[index]];
    commit({ ...project, imageLayers });
  }
  function duplicateImageLayer(layerId: string) {
    const layer = project.imageLayers.find((item) => item.id === layerId);
    if (!layer) return;
    const duplicate = { ...layer, id: crypto.randomUUID(), name: `${layer.name} copy`, x: layer.x + 2, y: layer.y + 2 };
    const index = project.imageLayers.findIndex((item) => item.id === layerId);
    commit({ ...project, imageLayers: [...project.imageLayers.slice(0, index + 1), duplicate, ...project.imageLayers.slice(index + 1)] });
    setSelectedImageLayerId(duplicate.id);
  }
  function deleteImageLayer(layerId: string) {
    commit({ ...project, imageLayers: project.imageLayers.filter((layer) => layer.id !== layerId) });
    if (selectedImageLayerId === layerId) setSelectedImageLayerId(null);
  }
  /** Photoshop keyboard shortcuts for Image Studio. Returns true when the key was handled. */
  function handleImageShortcut(event: KeyboardEvent): boolean {
    const typing = event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement;
    if (typing) return false;
    const key = event.key.toLowerCase();
    const command = event.ctrlKey || event.metaKey;
    const run = (action: () => void) => { event.preventDefault(); action(); return true; };
    if (command && key === 'a') return run(() => setSelection(fullMask(project.canvas.width, project.canvas.height)));
    if (command && key === 'd') return run(() => setSelection(null));
    if (command && event.shiftKey && key === 'i') return run(() => invertSelection());
    if (command && key === 'j') return run(() => selection ? void layerViaCopy() : selectedImageLayerId && duplicateImageLayer(selectedImageLayerId));
    if (command && (key === '=' || key === '+')) return run(() => setCanvasZoom((value) => Math.min(4, Math.round(value * 1.25 * 100) / 100)));
    if (command && key === '-') return run(() => setCanvasZoom((value) => Math.max(0.25, Math.round(value / 1.25 * 100) / 100)));
    if (command && key === '0') return run(() => { setCanvasZoom(1); setCanvasPan({ x: 0, y: 0 }); });
    if (event.key === 'Backspace' && (event.altKey || command)) return run(() => void editLayerPixels((canvas, mask) => fillPixels(canvas, event.altKey ? brush.color : backgroundColor, mask), 'Filled'));
    if ((event.key === 'Delete' || event.key === 'Backspace') && selection) return run(() => void editLayerPixels((canvas, mask) => clearPixels(canvas, mask), 'Cleared selected pixels'));
    if (command || event.altKey) return false;
    const tools: Record<string, typeof imageTool> = { v: 'move', m: event.shiftKey ? 'ellipse' : 'marquee', l: 'lasso', w: 'wand', b: 'brush', e: 'eraser', g: event.shiftKey ? 'gradient' : 'bucket', i: 'eyedropper', h: 'hand' };
    if (tools[key]) return run(() => setImageTool(tools[key]));
    if (key === 'x') return run(() => { setBrush((value) => ({ ...value, color: backgroundColor })); setBackgroundColor(brush.color); });
    if (key === 'd') return run(() => { setBrush((value) => ({ ...value, color: '#000000' })); setBackgroundColor('#ffffff'); });
    return false;
  }
  /** The selected layer when it can take pixel edits, with a reason when it cannot. */
  function editableRasterLayer(): { layer: ImageLayer; url: string } | string {
    const layer = project.imageLayers.find((item) => item.id === selectedImageLayerId);
    if (!layer) return 'Select a layer first.';
    if (layer.shape || layer.text) return `“${layer.name}” is a vector layer. Rasterize it first.`;
    if (layer.locked) return `“${layer.name}” is locked.`;
    if (!layer.visible) return `“${layer.name}” is hidden.`;
    const url = mediaUrls[layer.assetId];
    if (!url) return `“${layer.name}” is still loading.`;
    return { layer, url };
  }
  /**
   * Loads the selected layer's pixels, runs a pixel operation in image space (with the selection projected into
   * that space), and stores the result as a new undoable layer version.
   */
  async function editLayerPixels(operation: (canvas: HTMLCanvasElement, selectionMask: HTMLCanvasElement | null, toImage: (point: { x: number; y: number }) => { x: number; y: number }) => boolean | void, label: string) {
    const target = editableRasterLayer();
    if (typeof target === 'string') { setNotice(target); return; }
    if (pixelBusy) return;
    setPixelBusy(true);
    try {
      const canvas = await loadCanvas(target.url);
      const toFrame = layerImageToFrame(target.layer, canvas.width, canvas.height, project.canvas.width, project.canvas.height);
      const mask = selection ? maskToImageSpace(selection, toFrame, canvas.width, canvas.height) : null;
      const toImage = (point: { x: number; y: number }) => applyAffine(invertAffine(toFrame), point);
      if (operation(canvas, mask, toImage) === false) { setNotice('Click on the layer’s pixels.'); return; }
      await applyLayerPixels(target.layer.id, await canvasBlob(canvas));
      setNotice(`${label} on “${target.layer.name}”.`);
    } catch (error) {
      setNotice(`${label} failed: ${(error as Error).message}`);
    } finally {
      setPixelBusy(false);
    }
  }
  function applySelection(next: HTMLCanvasElement, mode: SelectionMode) {
    const combined = combineMasks(selection, next, mode);
    setSelection(maskBounds(combined) ? combined : null);
  }
  function selectShape(shape: SelectionShape, mode: SelectionMode) {
    const empty = shape.type === 'polygon' ? shape.points.length < 3 : shape.width < 1 || shape.height < 1;
    if (empty) { if (mode === 'replace') setSelection(null); return; }
    applySelection(maskFromShape(project.canvas.width, project.canvas.height, shape), mode);
  }
  function invertSelection() {
    setSelection(selection ? invertMask(selection) : fullMask(project.canvas.width, project.canvas.height));
  }
  async function magicWand(point: { x: number; y: number }, mode: SelectionMode) {
    const target = editableRasterLayer();
    if (typeof target === 'string') { setNotice(target); return; }
    try {
      const canvas = await loadCanvas(target.url);
      const toFrame = layerImageToFrame(target.layer, canvas.width, canvas.height, project.canvas.width, project.canvas.height);
      const local = applyAffine(invertAffine(toFrame), point);
      if (local.x < 0 || local.y < 0 || local.x >= canvas.width || local.y >= canvas.height) { if (mode === 'replace') setSelection(null); return; }
      const pixels = canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, canvas.width, canvas.height);
      const region = floodRegion(pixels.data, canvas.width, canvas.height, local.x, local.y, fillTolerance, fillContiguous);
      applySelection(regionToFrameMask(region, canvas.width, canvas.height, toFrame, project.canvas.width, project.canvas.height), mode);
    } catch (error) {
      setNotice(`Magic wand failed: ${(error as Error).message}`);
    }
  }
  /** Eyedropper samples the visible composite, like Photoshop's default "All layers" sampling. */
  async function sampleColor(point: { x: number; y: number }) {
    try {
      const blob = await renderEditedImage(null, project, 'image/png');
      const bitmap = await createImageBitmap(blob);
      const canvas = document.createElement('canvas');
      canvas.width = 1; canvas.height = 1;
      const context = canvas.getContext('2d')!;
      context.drawImage(bitmap, Math.floor(point.x), Math.floor(point.y), 1, 1, 0, 0, 1, 1);
      bitmap.close();
      const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
      if (a === 0) { setNotice('That spot is transparent.'); return; }
      setBrush((value) => ({ ...value, color: rgbToHex(r, g, b) }));
    } catch (error) {
      setNotice(`Could not sample the color: ${(error as Error).message}`);
    }
  }
  /** Layer › New › Layer via Copy (Ctrl+J): selected pixels of the current layer on a new layer above it. */
  async function layerViaCopy() {
    const target = editableRasterLayer();
    if (typeof target === 'string') { setNotice(target); return; }
    try {
      const canvas = await loadCanvas(target.url);
      const toFrame = layerImageToFrame(target.layer, canvas.width, canvas.height, project.canvas.width, project.canvas.height);
      const copy = copyPixels(canvas, selection ? maskToImageSpace(selection, toFrame, canvas.width, canvas.height) : null);
      const blob = await canvasBlob(copy);
      const assetId = crypto.randomUUID();
      await storeMedia(assetId, blob);
      mediaUrlMap.current = { ...mediaUrlMap.current, [assetId]: URL.createObjectURL(blob) };
      setMediaUrls({ ...mediaUrlMap.current });
      const asset: MediaAsset = { id: assetId, name: `${target.layer.name} copy.png`, kind: 'image', mimeType: 'image/png', size: blob.size };
      const layer: ImageLayer = { ...target.layer, id: crypto.randomUUID(), assetId, name: `${target.layer.name} copy`, paint: true, locked: false };
      const index = project.imageLayers.findIndex((item) => item.id === target.layer.id);
      commit({ ...project, assets: [...project.assets, asset], imageLayers: [...project.imageLayers.slice(0, index + 1), layer, ...project.imageLayers.slice(index + 1)] });
      setSelectedImageLayerId(layer.id);
      setSelection(null);
      setNotice(`Copied the ${selection ? 'selection' : 'layer'} to “${layer.name}”.`);
    } catch (error) {
      setNotice(`Layer via copy failed: ${(error as Error).message}`);
    }
  }
  function handleSurfacePoint(tool: 'wand' | 'bucket' | 'eyedropper', point: { x: number; y: number }, mode: SelectionMode) {
    if (tool === 'wand') void magicWand(point, mode);
    else if (tool === 'eyedropper') void sampleColor(point);
    else void editLayerPixels((canvas, mask, toImage) => bucketFill(canvas, toImage(point), brush.color, fillTolerance, fillContiguous, mask, brush.opacity), 'Paint bucket');
  }
  /** Adds a transparent, canvas-sized raster layer above the current selection for brush work. */
  async function addPaintLayer() {
    try {
      const width = Math.min(project.canvas.width, 4096);
      const height = Math.min(project.canvas.height, 4096);
      const blob = await createBlankLayerBlob(width, height);
      const assetId = crypto.randomUUID();
      await storeMedia(assetId, blob);
      const url = URL.createObjectURL(blob);
      mediaUrlMap.current = { ...mediaUrlMap.current, [assetId]: url };
      setMediaUrls({ ...mediaUrlMap.current });
      let number = 1;
      while (project.imageLayers.some((layer) => layer.name === `Paint layer ${number}`)) number += 1;
      const name = `Paint layer ${number}`;
      const asset: MediaAsset = { id: assetId, name: `${name}.png`, kind: 'image', mimeType: 'image/png', size: blob.size };
      const layer: ImageLayer = { id: crypto.randomUUID(), assetId, name, visible: true, locked: false, opacity: 1, blendMode: 'normal', mask: 'none', x: 0, y: 0, scale: 1, rotation: 0, cropLeft: 0, cropTop: 0, cropRight: 0, cropBottom: 0, paint: true };
      const index = project.imageLayers.findIndex((item) => item.id === selectedImageLayerId);
      const imageLayers = index < 0 ? [...project.imageLayers, layer] : [...project.imageLayers.slice(0, index + 1), layer, ...project.imageLayers.slice(index + 1)];
      commit({ ...project, assets: [...project.assets, asset], imageLayers });
      setSelectedImageLayerId(layer.id);
      setSelectedAssetId(assetId);
      setImageTool('brush');
      setNotice(`${name} added. Paint with the brush (B) or erase (E).`);
    } catch (error) {
      setNotice(`Could not create a paint layer: ${(error as Error).message}`);
    }
  }
  /**
   * Stores a painted stroke as a new image asset and points the layer at it. Keeping the previous
   * asset in IndexedDB makes every stroke undoable through the normal project undo stack.
   */
  async function applyLayerPixels(layerId: string, blob: Blob) {
    const layer = project.imageLayers.find((item) => item.id === layerId);
    const previous = layer && project.assets.find((asset) => asset.id === layer.assetId);
    if (!layer || !previous) return;
    try {
      const assetId = crypto.randomUUID();
      await storeMedia(assetId, blob);
      const url = URL.createObjectURL(blob);
      mediaUrlMap.current = { ...mediaUrlMap.current, [assetId]: url };
      setMediaUrls({ ...mediaUrlMap.current });
      const baseName = previous.name.replace(/\.[^.]+$/, '');
      const asset: MediaAsset = { id: assetId, name: `${baseName}.png`, kind: 'image', mimeType: 'image/png', size: blob.size };
      const stillUsed = project.clips.some((clip) => clip.assetId === previous.id) || project.imageLayers.some((item) => item.id !== layerId && item.assetId === previous.id);
      const copiedEffects = project.effects.filter((effect) => effect.assetId === previous.id).map((effect) => ({ ...effect, id: crypto.randomUUID(), assetId }));
      const colorAdjustments = { ...project.colorAdjustments };
      if (colorAdjustments[previous.id]) colorAdjustments[assetId] = colorAdjustments[previous.id];
      if (!stillUsed) delete colorAdjustments[previous.id];
      commit({
        ...project,
        assets: [...project.assets.filter((item) => stillUsed || item.id !== previous.id), asset],
        effects: [...project.effects.filter((effect) => stillUsed || effect.assetId !== previous.id), ...copiedEffects],
        colorAdjustments,
        imageLayers: project.imageLayers.map((item) => item.id === layerId ? { ...item, assetId } : item),
      });
      if (selectedAssetId === previous.id) setSelectedAssetId(assetId);
    } catch (error) {
      setNotice(`Could not save the brush stroke: ${(error as Error).message}`);
    }
  }
  function beginImageLayerDrag(event: ReactPointerEvent<Element>, layer: ImageLayer) {
    if (layer.locked) return;
    event.preventDefault();
    const bounds = event.currentTarget.parentElement?.getBoundingClientRect();
    if (!bounds || bounds.width <= 0 || bounds.height <= 0) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setSelectedImageLayerId(layer.id);
    setSelectedAssetId(layer.assetId);
    imageLayerDrag.current = {
      layerId: layer.id, startX: event.clientX, startY: event.clientY, width: bounds.width, height: bounds.height,
      originalX: layer.x, originalY: layer.y, originalProject: project, changed: false,
    };
  }
  function moveImageLayer(event: ReactPointerEvent<Element>) {
    const drag = imageLayerDrag.current;
    if (!drag) return;
    event.preventDefault();
    const x = drag.originalX + (event.clientX - drag.startX) / drag.width * 100;
    const y = drag.originalY + (event.clientY - drag.startY) / drag.height * 100;
    drag.changed ||= Math.abs(x - drag.originalX) > 0.01 || Math.abs(y - drag.originalY) > 0.01;
    setProject({ ...drag.originalProject, imageLayers: drag.originalProject.imageLayers.map((layer) => layer.id === drag.layerId ? { ...layer, x, y } : layer) });
    setSaved(false);
  }
  function finishImageLayerDrag() {
    const drag = imageLayerDrag.current;
    if (!drag) return;
    imageLayerDrag.current = null;
    if (drag.changed) {
      undoStack.current.push(drag.originalProject);
      redoStack.current = [];
    }
  }
  function beginImageLayerResize(event: ReactPointerEvent<HTMLButtonElement>, layer: ImageLayer) {
    if (layer.locked) return;
    event.preventDefault();
    event.stopPropagation();
    const bounds = event.currentTarget.parentElement?.getBoundingClientRect();
    if (!bounds || bounds.width <= 0 || bounds.height <= 0) return;
    const centerX = bounds.left + bounds.width / 2;
    const centerY = bounds.top + bounds.height / 2;
    const startDistance = Math.hypot(event.clientX - centerX, event.clientY - centerY);
    if (startDistance <= 0) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setSelectedImageLayerId(layer.id);
    setSelectedAssetId(layer.assetId);
    imageLayerResize.current = { layerId: layer.id, centerX, centerY, startDistance, originalScale: layer.scale, originalProject: project, changed: false };
  }
  function moveImageLayerResize(event: ReactPointerEvent<HTMLDivElement>) {
    const resize = imageLayerResize.current;
    if (!resize) return;
    event.preventDefault();
    const distance = Math.hypot(event.clientX - resize.centerX, event.clientY - resize.centerY);
    const scale = Math.max(0.1, Math.min(5, resize.originalScale * distance / resize.startDistance));
    resize.changed ||= Math.abs(scale - resize.originalScale) > 0.001;
    setProject({ ...resize.originalProject, imageLayers: resize.originalProject.imageLayers.map((layer) => layer.id === resize.layerId ? { ...layer, scale } : layer) });
    setSaved(false);
  }
  function finishImageLayerResize() {
    const resize = imageLayerResize.current;
    if (!resize) return;
    imageLayerResize.current = null;
    if (resize.changed) {
      undoStack.current.push(resize.originalProject);
      redoStack.current = [];
    }
  }
  function addTrack(kind: 'video' | 'audio') {
    const label = kind === 'video' ? 'Video' : 'Audio';
    let number = 1;
    while (project.tracks.some((track) => track.name === `${label} ${number}`)) number += 1;
    const track: Track = {
      id: crypto.randomUUID(),
      name: `${label} ${number}`,
      kind,
      color: kind === 'video' ? '#ad7dff' : '#eaa65c',
      muted: false,
      hidden: false,
      locked: false,
    };
    commit({ ...project, tracks: [...project.tracks, track] });
    setNotice(`${track.name} track added.`);
  }
  function moveTrack(trackId: string, direction: -1 | 1) {
    const index = project.tracks.findIndex((track) => track.id === trackId);
    const destination = index + direction;
    if (index < 0 || destination < 0 || destination >= project.tracks.length) return;
    const tracks = [...project.tracks];
    [tracks[index], tracks[destination]] = [tracks[destination], tracks[index]];
    commit({ ...project, tracks });
  }
  function renameTrack(trackId: string, draft: string) {
    const name = draft.trim();
    if (!name) {
      setNotice('Track name cannot be empty.');
      return;
    }
    const track = project.tracks.find((item) => item.id === trackId);
    if (!track) return;
    if (track.name === name) return;
    commit({ ...project, tracks: project.tracks.map((item) => item.id === trackId ? { ...item, name } : item) });
    setTrackNames((previous) => ({ ...previous, [trackId]: name }));
    setNotice(`Track renamed to ${name}.`);
  }
  function deleteTrack(trackId: string) {
    const track = project.tracks.find((item) => item.id === trackId);
    if (!track) return;
    const trackClips = project.clips.filter((clip) => clip.trackId === trackId);
    const clipSummary = trackClips.length === 1 ? '1 clip' : `${trackClips.length} clips`;
    if (!window.confirm(`Delete "${track.name}" and its ${clipSummary}? You can undo this action.`)) return;
    commit({
      ...project,
      tracks: project.tracks.filter((item) => item.id !== trackId),
      clips: project.clips.filter((clip) => clip.trackId !== trackId),
    });
    if (trackClips.some((clip) => clip.id === selectedClipId)) {
      setSelectedClipId(null);
      setPlaying(false);
    }
    setNotice(`${track.name} and its ${clipSummary} deleted.`);
  }
  function togglePlayback() {
    if (playing) {
      setPlaying(false);
      return;
    }
    if (sequenceDuration <= 0) {
      setNotice('Add a clip to the timeline before starting playback.');
      return;
    }
    setPreviewMode('timeline');
    if (playhead >= sequenceDuration) setPlayhead(0);
    setPlaying(true);
  }
  function splitSelectedClip() {
    const clip = project.clips.find((item) => item.id === selectedClipId);
    if (!clip || playhead <= clip.start + 0.05 || playhead >= clip.start + clip.duration - 0.05) { setNotice('Place the playhead inside a selected clip to split it.'); return; }
    const firstDuration = playhead - clip.start;
    const secondDuration = clip.duration - firstDuration;
    const first: TimelineClip = { ...clip, duration: firstDuration, transitionIn: Math.min(clip.transitionIn ?? 0, firstDuration / 2), transitionOut: undefined };
    const second: TimelineClip = { ...clip, id: crypto.randomUUID(), start: playhead, duration: secondDuration, sourceOffset: clipSourceTimeAt(clip, playhead), transitionIn: undefined, transitionOut: Math.min(clip.transitionOut ?? 0, secondDuration / 2) };
    commit({ ...project, clips: project.clips.flatMap((item) => item.id === clip.id ? [first, second] : [item]) });
    setSelectedClipId(second.id); setPreviewMode('timeline'); setNotice('Clip split at the playhead.');
  }
  function deleteSelectedClip() {
    if (!selectedClipId) return;
    commit({ ...project, clips: project.clips.filter((clip) => clip.id !== selectedClipId) }); setSelectedClipId(null); setPreviewMode('timeline'); setPlaying(false); setNotice('Timeline clip removed.');
  }
  function duplicateSelectedClip() {
    const clip = project.clips.find((item) => item.id === selectedClipId);
    if (!clip) return;
    const duplicate = { ...clip, id: crypto.randomUUID(), start: clip.start + clip.duration + 0.15 };
    commit({ ...project, clips: [...project.clips, duplicate] }); setSelectedClipId(duplicate.id); setPreviewMode('timeline'); setPlayhead(duplicate.start); setNotice('Clip duplicated.');
  }
  function updateClipDuration(clipId: string, mediaDuration: number) {
    const clip = project.clips.find((item) => item.id === clipId);
    const asset = clip && project.assets.find((item) => item.id === clip.assetId);
    const defaultDuration = asset?.kind === 'audio' ? 8 : 4;
    const timelineDuration = clip ? (mediaDuration - clip.sourceOffset) / (clip.speed ?? 1) : 0;
    if (clip && asset && clip.sourceOffset === 0 && Math.abs(clip.duration - defaultDuration) < 0.01 && Number.isFinite(mediaDuration) && mediaDuration > 0 && Math.abs(clip.duration - timelineDuration) > 0.25) {
      commit({ ...project, clips: project.clips.map((item) => item.id === clip.id ? { ...item, duration: timelineDuration, transitionIn: Math.min(item.transitionIn ?? 0, timelineDuration / 2), transitionOut: Math.min(item.transitionOut ?? 0, timelineDuration / 2) } : item) });
    }
  }
  function addEffect(type: EffectId) {
    if (!selectedAsset) {
      setNotice('Select an image or video in the media library before adding an effect.');
      return;
    }
    if (selectedAsset.kind === 'audio') {
      setNotice('Visual effects can be applied to images and videos, not audio.');
      return;
    }
    if (selectedEffects.some((effect) => effect.type === type)) return;
    const effect: AppliedEffect = { id: crypto.randomUUID(), assetId: selectedAsset.id, type, strength: 50, enabled: true };
    commit({ ...project, effects: [...project.effects, effect] });
    setNotice(`${effectRegistry.find((item) => item.id === type)?.name ?? type} effect added to ${selectedAsset.name}.`);
  }
  function updateEffect(effectId: string, patch: Partial<Pick<AppliedEffect, 'strength' | 'enabled'>>) {
    commit({ ...project, effects: project.effects.map((effect) => effect.id === effectId ? { ...effect, ...patch } : effect) });
  }
  function removeEffect(effectId: string) {
    commit({ ...project, effects: project.effects.filter((effect) => effect.id !== effectId) });
  }
  function updateClipSpeed(speed: number) {
    if (!selectedClip || !Number.isFinite(speed) || speed < MIN_CLIP_SPEED || speed > MAX_CLIP_SPEED) return;
    const normalizedSpeed = Math.round(speed * 100) / 100;
    const duration = clipDurationAtSpeed(selectedClip, normalizedSpeed);
    commit({
      ...project,
      clips: project.clips.map((clip) => clip.id === selectedClip.id
        ? {
          ...clip,
          speed: normalizedSpeed,
          duration,
          transitionIn: Math.min(clip.transitionIn ?? 0, duration / 2) || undefined,
          transitionOut: Math.min(clip.transitionOut ?? 0, duration / 2) || undefined,
        }
        : clip),
    });
  }
  function updateColorAdjustment(patch: Partial<ColorAdjustment>) {
    if (!selectedAsset || selectedAsset.kind === 'audio') return;
    commit({
      ...project,
      colorAdjustments: {
        ...project.colorAdjustments,
        [selectedAsset.id]: { ...selectedColorAdjustment, ...patch },
      },
    });
  }
  function updateCanvasPreset(presetId: string) {
    const preset = CANVAS_PRESETS.find((item) => item.id === presetId);
    if (!preset) return;
    commit({ ...project, canvas: { ...project.canvas, width: preset.width, height: preset.height } });
  }
  function updateCanvasDimension(field: 'width' | 'height', value: number) {
    if (!Number.isInteger(value) || value < 1 || value > MAX_CANVAS_DIMENSION || value * (field === 'width' ? project.canvas.height : project.canvas.width) > MAX_CANVAS_PIXELS) return;
    commit({ ...project, canvas: { ...project.canvas, [field]: value } });
  }
  function updateFrameRate(value: number) {
    if (!FRAME_RATE_PRESETS.some((fps) => fps === value)) return;
    commit({ ...project, canvas: { ...project.canvas, fps: value } });
  }
  function addTextOverlays(overlays: TextOverlay[]) {
    if (!overlays.length) return;
    commit({ ...project, textOverlays: [...project.textOverlays, ...overlays] });
    setSelectedTextOverlayId(overlays[0].id);
    setPreviewMode('timeline');
    setPlayhead(overlays[0].start);
    setNotice(`${overlays.length} ${overlays[0].kind === 'caption' ? 'caption' : 'title'}${overlays.length === 1 ? '' : 's'} added.`);
  }
  function duplicateTextOverlay(overlayId: string) {
    const overlay = project.textOverlays.find((item) => item.id === overlayId);
    if (!overlay) return;
    const duplicate = { ...overlay, id: crypto.randomUUID(), start: overlay.start + overlay.duration };
    commit({ ...project, textOverlays: [...project.textOverlays, duplicate] });
    setSelectedTextOverlayId(duplicate.id);
  }
  function updateTextOverlay(updated: TextOverlay) {
    commit({ ...project, textOverlays: project.textOverlays.map((overlay) => overlay.id === updated.id ? updated : overlay) });
  }
  function removeTextOverlay(id: string) {
    if (!project.textOverlays.some((overlay) => overlay.id === id)) return;
    commit({ ...project, textOverlays: project.textOverlays.filter((overlay) => overlay.id !== id) });
    if (selectedTextOverlayId === id) setSelectedTextOverlayId(null);
  }
  function updateTransition(field: 'transitionIn' | 'transitionOut', value: number) {
    if (!selectedClip) return;
    commit({ ...project, clips: project.clips.map((clip) => clip.id === selectedClip.id ? { ...clip, [field]: value || undefined } : clip) });
  }
  function updateTransitionStyle(field: 'transitionInStyle' | 'transitionOutStyle', style: TransitionStyle) {
    if (!selectedClip) return;
    const durationField = field === 'transitionInStyle' ? 'transitionIn' : 'transitionOut';
    // Picking a style on a clip without a transition gives it a sensible default length.
    const length = selectedClip[durationField] || Math.min(0.5, selectedClip.duration / 2);
    commit({ ...project, clips: project.clips.map((clip) => clip.id === selectedClip.id ? { ...clip, [field]: style, [durationField]: length } : clip) });
  }
  /** Starts a drag-style edit: intermediate states skip the undo stack and the original is pushed once at the end. */
  function beginLiveEdit() { liveEditOrigin.current ??= project; }
  function endLiveEdit() {
    if (!liveEditOrigin.current) return;
    undoStack.current.push(liveEditOrigin.current);
    redoStack.current = [];
    liveEditOrigin.current = null;
  }
  function liveUpdateElement(id: string, patch: Partial<TimelineElement>) {
    setProject((current) => ({ ...current, elements: current.elements.map((element) => element.id === id ? { ...element, ...patch } : element) }));
    setSaved(false);
  }
  function addElement(content: Pick<TimelineElement, 'shape' | 'sticker'>) {
    const element: TimelineElement = { id: crypto.randomUUID(), start: Math.max(0, Math.round(playhead * project.canvas.fps) / project.canvas.fps), duration: 3, x: 0.5, y: 0.5, rotation: 0, opacity: 1, animation: 'pop', ...content };
    commit({ ...project, elements: [...project.elements, element] });
    setSelectedElementId(element.id);
    setPreviewMode('timeline');
    setNotice(`${element.sticker ? `Sticker ${element.sticker.emoji}` : shapeLabels[element.shape!.kind]} added at ${element.start.toFixed(1)} s. Drag it on the preview to place it.`);
  }
  function updateElement(updated: TimelineElement) {
    commit({ ...project, elements: project.elements.map((element) => element.id === updated.id ? updated : element) });
  }
  function duplicateElement(id: string) {
    const element = project.elements.find((item) => item.id === id);
    if (!element) return;
    const copy = { ...element, id: crypto.randomUUID(), x: element.x + 0.03, y: element.y + 0.03 };
    commit({ ...project, elements: [...project.elements, copy] });
    setSelectedElementId(copy.id);
  }
  function removeElement(id: string) {
    commit({ ...project, elements: project.elements.filter((element) => element.id !== id) });
    if (selectedElementId === id) setSelectedElementId(null);
  }
  function selectElement(id: string) {
    setSelectedElementId(id);
    setActiveTool('elements');
    setPreviewMode('timeline');
  }
  /** Image Studio: vector shape and text layers need no media asset. */
  function addVectorLayer(content: Pick<ImageLayer, 'shape' | 'text'>) {
    const base = content.shape ? shapeLabels[content.shape.kind] : 'Text';
    let number = 1;
    while (project.imageLayers.some((layer) => layer.name === `${base} ${number}`)) number += 1;
    const layer: ImageLayer = { id: crypto.randomUUID(), assetId: '', name: `${base} ${number}`, visible: true, locked: false, opacity: 1, blendMode: 'normal', mask: 'none', x: 0, y: 0, scale: 1, rotation: 0, cropLeft: 0, cropTop: 0, cropRight: 0, cropBottom: 0, ...content };
    const index = project.imageLayers.findIndex((item) => item.id === selectedImageLayerId);
    const imageLayers = index < 0 ? [...project.imageLayers, layer] : [...project.imageLayers.slice(0, index + 1), layer, ...project.imageLayers.slice(index + 1)];
    commit({ ...project, imageLayers });
    setSelectedImageLayerId(layer.id);
    setImageTool('move');
    setShapePickerOpen(false);
  }
  /** Converts a shape or text layer to pixels so it can be painted on, like Photoshop's Rasterize Layer. */
  async function rasterizeLayer(layerId: string) {
    const layer = project.imageLayers.find((item) => item.id === layerId);
    if (!layer || !(layer.shape || layer.text)) return;
    try {
      const canvas = document.createElement('canvas');
      canvas.width = project.canvas.width;
      canvas.height = project.canvas.height;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Canvas is unavailable in this browser.');
      context.translate(canvas.width / 2, canvas.height / 2);
      drawVectorLayer(context, layer);
      const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((result) => result ? resolve(result) : reject(new Error('Could not encode the layer.')), 'image/png'));
      const assetId = crypto.randomUUID();
      await storeMedia(assetId, blob);
      mediaUrlMap.current = { ...mediaUrlMap.current, [assetId]: URL.createObjectURL(blob) };
      setMediaUrls({ ...mediaUrlMap.current });
      const asset: MediaAsset = { id: assetId, name: `${layer.name}.png`, kind: 'image', mimeType: 'image/png', size: blob.size };
      const { shape: _shape, text: _text, ...rest } = layer;
      commit({ ...project, assets: [...project.assets, asset], imageLayers: project.imageLayers.map((item) => item.id === layerId ? { ...rest, assetId, paint: true } : item) });
      setNotice(`${layer.name} rasterized. You can now paint on it.`);
    } catch (error) {
      setNotice(`Could not rasterize the layer: ${(error as Error).message}`);
    }
  }
  /** Timeline blocks for titles, captions and elements: move, or trim either edge. */
  function beginGraphicDrag(event: ReactPointerEvent<HTMLDivElement>, type: 'overlay' | 'element', id: string, start: number, itemDuration: number) {
    if (event.button > 0) return;
    const content = event.currentTarget.closest<HTMLElement>('.timeline-content');
    const bounds = content?.getBoundingClientRect();
    event.stopPropagation();
    if (type === 'element') selectElement(id);
    else {
      const overlay = project.textOverlays.find((item) => item.id === id);
      setSelectedTextOverlayId(id);
      setActiveTool(overlay?.kind === 'caption' ? 'captions' : 'text');
      setPreviewMode('timeline');
    }
    if (!bounds?.width) return;
    const handle = event.target instanceof HTMLElement ? event.target.dataset.graphicTrim : undefined;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    graphicDrag.current = { type, id, mode: handle === 'start' ? 'trim-start' : handle === 'end' ? 'trim-end' : 'move', originX: event.clientX, secondsPerPixel: duration / bounds.width, start, duration: itemDuration, origin: project, changed: false };
  }
  function moveGraphicDrag(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = graphicDrag.current;
    if (!drag) return;
    const fps = project.canvas.fps;
    const delta = Math.round((event.clientX - drag.originX) * drag.secondsPerPixel * fps) / fps;
    const minimum = 1 / fps;
    let start = drag.start;
    let length = drag.duration;
    if (drag.mode === 'move') start = Math.max(0, drag.start + delta);
    else if (drag.mode === 'trim-end') length = Math.max(minimum, drag.duration + delta);
    else { const shift = Math.max(-drag.start, Math.min(drag.duration - minimum, delta)); start = drag.start + shift; length = drag.duration - shift; }
    drag.changed = true;
    const timing = { start, duration: length };
    setProject(drag.type === 'element'
      ? { ...drag.origin, elements: drag.origin.elements.map((item) => item.id === drag.id ? { ...item, ...timing } : item) }
      : { ...drag.origin, textOverlays: drag.origin.textOverlays.map((item) => item.id === drag.id ? { ...item, ...timing } : item) });
    setPlayhead(drag.mode === 'trim-end' ? start + length - minimum : start);
    setSaved(false);
  }
  function endGraphicDrag() {
    const drag = graphicDrag.current;
    graphicDrag.current = null;
    if (drag?.changed) { undoStack.current.push(drag.origin); redoStack.current = []; }
  }
  /** Removes the selected clip and closes the gap by pulling later clips on the same track left. */
  function rippleDeleteSelectedClip() {
    const clip = project.clips.find((item) => item.id === selectedClipId);
    if (!clip) return;
    const track = project.tracks.find((item) => item.id === clip.trackId);
    if (track?.locked) { setNotice('Unlock the track before deleting its clips.'); return; }
    const end = clip.start + clip.duration;
    commit({ ...project, clips: project.clips.filter((item) => item.id !== clip.id).map((item) => item.trackId === clip.trackId && item.start >= end - 0.0001 ? { ...item, start: Math.max(0, item.start - clip.duration) } : item) });
    setSelectedClipId(null); setPlaying(false); setPreviewMode('timeline'); setNotice('Clip removed and the gap closed.');
  }
  function updateClipVolume(value: number) {
    if (!selectedClip) return;
    commit({ ...project, clips: project.clips.map((clip) => clip.id === selectedClip.id ? { ...clip, volume: value } : clip) });
  }
  function updateVisualTransform(patch: Partial<Pick<TimelineClip, 'x' | 'y' | 'scale' | 'rotation' | 'opacity'>>) {
    if (!selectedClip) return;
    const safePatch: typeof patch = {};
    if (patch.x !== undefined && Number.isFinite(patch.x)) safePatch.x = Math.max(-100000, Math.min(100000, patch.x));
    if (patch.y !== undefined && Number.isFinite(patch.y)) safePatch.y = Math.max(-100000, Math.min(100000, patch.y));
    if (patch.scale !== undefined && Number.isFinite(patch.scale)) safePatch.scale = Math.max(0.1, Math.min(5, patch.scale));
    if (patch.rotation !== undefined && Number.isFinite(patch.rotation)) safePatch.rotation = Math.max(-3600, Math.min(3600, patch.rotation));
    if (patch.opacity !== undefined && Number.isFinite(patch.opacity)) safePatch.opacity = Math.max(0, Math.min(1, patch.opacity));
    if (!Object.keys(safePatch).length) return;
    const updated = selectedClip.keyframes?.length
      ? (() => {
        const values = { ...clipTransformAt(selectedClip, selectedClipLocalTime), ...safePatch };
        const keyframe: ClipKeyframe = { time: selectedKeyframeTime, ...values };
        const keyframes = [...selectedClip.keyframes.filter((item) => Math.abs(item.time - selectedKeyframeTime) >= 0.0001), keyframe].sort((a, b) => a.time - b.time);
        return { ...selectedClip, keyframes };
      })()
      : { ...selectedClip, ...safePatch };
    commit({ ...project, clips: project.clips.map((clip) => clip.id === selectedClip.id ? updated : clip) });
  }
  function addVisualKeyframe() {
    if (!selectedClip) return;
    const transform: ClipKeyframe = { time: selectedKeyframeTime, ...clipTransformAt(selectedClip, selectedClipLocalTime) };
    const keyframes = [...(selectedClip.keyframes ?? []).filter((item) => Math.abs(item.time - selectedKeyframeTime) >= 0.0001), transform].sort((a, b) => a.time - b.time);
    commit({ ...project, clips: project.clips.map((clip) => clip.id === selectedClip.id ? { ...clip, keyframes } : clip) });
    setNotice(`Keyframe ${selectedKeyframe ? 'updated' : 'added'} at ${selectedKeyframeTime.toFixed(2)} seconds.`);
  }
  function removeVisualKeyframe() {
    if (!selectedClip || !selectedKeyframe) return;
    const keyframes = selectedClip.keyframes?.filter((item) => item !== selectedKeyframe) ?? [];
    commit({ ...project, clips: project.clips.map((clip) => clip.id === selectedClip.id ? { ...clip, keyframes } : clip) });
  }
  function startTimelineDrag(event: ReactPointerEvent<HTMLButtonElement>, clip: TimelineClip) {
    if (event.button > 0) return;
    const handle = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>('[data-trim-handle]') : null;
    const content = event.currentTarget.closest<HTMLElement>('.timeline-content');
    const bounds = content?.getBoundingClientRect();
    if (!bounds?.width) return;
    event.preventDefault();
    event.stopPropagation();
    const track = project.tracks.find((item) => item.id === clip.trackId);
    if (track?.locked) return;
    const mode = handle?.dataset.trimHandle === 'start'
      ? 'trim-start'
      : handle?.dataset.trimHandle === 'end'
        ? 'trim-end'
        : 'move';
    setPlaying(false);
    setPreviewMode('timeline');
    setSelectedClipId(clip.id);
    setSelectedAssetId(clip.assetId);
    timelineDrag.current = {
      clipId: clip.id,
      mode,
      originX: event.clientX,
      secondsPerPixel: duration / bounds.width,
      fps: project.canvas.fps,
      originalClip: clip,
      originalProject: project,
      changed: false,
      snapPoints: [...project.clips.filter((item) => item.id !== clip.id).flatMap((item) => [item.start, item.start + item.duration]), playhead],
      snapTolerance: duration / bounds.width * 9,
      snapEnabled: timelineSnapEnabled,
    };
  }
  async function importFiles(files: FileList | null) {
    if (!files?.length) return;
    const imports = Array.from(files).filter((file) => file.type.startsWith('video/') || file.type.startsWith('image/') || file.type.startsWith('audio/')).map((file) => ({ file, asset: { id: crypto.randomUUID(), name: file.name, kind: (file.type.startsWith('audio/') ? 'audio' : file.type.startsWith('image/') ? 'image' : 'video') as MediaAsset['kind'], mimeType: file.type, size: file.size } }));
    if (!imports.length) { setNotice('Choose a video, image, or audio file.'); return; }
    setImportingMedia(true);
    try { await Promise.all(imports.map(({ file, asset }) => storeMedia(asset.id, file))); }
    catch (error) { setNotice(`Media could not be saved in browser storage: ${(error as Error).message}`); setImportingMedia(false); return; }
    const uploadErrors: string[] = [];
    const cloudAssets = sessionStorage.getItem('frameforge:access-token')
      ? await Promise.all(imports.map(async ({ file, asset }) => {
        try {
          const remote = await uploadCloudMedia(file);
          return { ...asset, cloudId: remote.id };
        } catch (error) {
          uploadErrors.push(`${asset.name}: ${(error as Error).message}`);
          return asset;
        }
      }))
      : imports.map(({ asset }) => asset);
    const additions = cloudAssets;
    const clips = [...project.clips];
    for (const asset of additions) {
      const track = project.tracks.find((item) => asset.kind === 'audio' ? item.kind === 'audio' : item.kind === 'video');
      if (!track) continue;
      const start = clips.filter((clip) => clip.trackId === track.id).reduce((end, clip) => Math.max(end, clip.start + clip.duration), 0);
      clips.push({ id: crypto.randomUUID(), assetId: asset.id, trackId: track.id, start, duration: asset.kind === 'audio' ? 8 : 4, sourceOffset: 0 });
    }
    if (clips.length > project.clips.length) {
      const selectedClip = clips[project.clips.length];
      setSelectedClipId(selectedClip.id);
      setPlayhead(selectedClip.start);
      setPreviewMode('timeline');
    }
    const urls = Object.fromEntries(imports.map(({ file, asset }) => [asset.id, URL.createObjectURL(file)]));
    mediaUrlMap.current = { ...mediaUrlMap.current, ...urls };
    setMediaUrls({ ...mediaUrlMap.current });
    setSelectedAssetId(additions[0].id);
    const newImageLayers: ImageLayer[] = additions.filter((asset) => asset.kind === 'image').map((asset) => ({
      id: crypto.randomUUID(), assetId: asset.id, name: asset.name, visible: true, locked: false, opacity: 1,
      blendMode: 'normal', mask: 'none', x: 0, y: 0, scale: 1, rotation: 0, cropLeft: 0, cropTop: 0, cropRight: 0, cropBottom: 0,
    }));
    commit({ ...project, assets: [...project.assets, ...additions], clips, imageLayers: [...project.imageLayers, ...newImageLayers] });
    if (newImageLayers.length) setSelectedImageLayerId(newImageLayers[newImageLayers.length - 1].id);
    setNotice(uploadErrors.length
      ? `${additions.length} media item${additions.length === 1 ? '' : 's'} added locally. Cloud upload failed for ${uploadErrors.join('; ')}.`
      : sessionStorage.getItem('frameforge:access-token')
        ? `${additions.length} media item${additions.length === 1 ? '' : 's'} saved on this device and uploaded to your account.`
        : `${additions.length} media item${additions.length === 1 ? '' : 's'} added and stored on this device.`);
    setImportingMedia(false);
  }
  async function addCloudMediaToProject(item: CloudMedia) {
    if (addingCloudMediaId) return;
    const existing = project.assets.find((asset) => asset.cloudId === item.id);
    if (existing) {
      setMediaLibraryTab('project');
      setSelectedAssetId(existing.id);
      setNotice(`“${item.name}” is already in this project.`);
      return;
    }
    setAddingCloudMediaId(item.id);
    try {
      const blob = await getCloudMediaContent(item.id);
      const assetId = crypto.randomUUID();
      const kind: MediaAsset['kind'] = item.mime_type.startsWith('audio/') ? 'audio' : item.mime_type.startsWith('image/') ? 'image' : 'video';
      const asset: MediaAsset = { id: assetId, name: item.name, kind, mimeType: item.mime_type, size: item.size, cloudId: item.id };
      await storeMedia(assetId, blob);
      const url = URL.createObjectURL(blob);
      mediaUrlMap.current = { ...mediaUrlMap.current, [assetId]: url };
      setMediaUrls({ ...mediaUrlMap.current });
      const clips = [...project.clips];
      const track = project.tracks.find((entry) => kind === 'audio' ? entry.kind === 'audio' : entry.kind === 'video');
      if (track) {
        const start = clips.filter((clip) => clip.trackId === track.id).reduce((end, clip) => Math.max(end, clip.start + clip.duration), 0);
        clips.push({ id: crypto.randomUUID(), assetId, trackId: track.id, start, duration: kind === 'audio' ? 8 : 4, sourceOffset: 0 });
        setSelectedClipId(clips[clips.length - 1].id);
        setPlayhead(start);
        setPreviewMode('timeline');
      } else {
        setSelectedClipId(null);
        setPreviewMode('asset');
      }
      const imageLayers: ImageLayer[] = kind === 'image'
        ? [...project.imageLayers, { id: crypto.randomUUID(), assetId, name: item.name, visible: true, locked: false, opacity: 1, blendMode: 'normal', mask: 'none', x: 0, y: 0, scale: 1, rotation: 0, cropLeft: 0, cropTop: 0, cropRight: 0, cropBottom: 0 }]
        : project.imageLayers;
      commit({ ...project, assets: [...project.assets, asset], clips, imageLayers });
      if (kind === 'image') setSelectedImageLayerId(imageLayers[imageLayers.length - 1].id);
      setSelectedAssetId(assetId);
      setMediaLibraryTab('project');
      setNotice(`Added “${item.name}” from your account library.`);
    } catch (error) {
      setNotice(`Could not add “${item.name}” to this project: ${(error as Error).message}`);
    } finally {
      setAddingCloudMediaId('');
    }
  }
  function addAssetToTimeline(assetId: string) {
    const asset = project.assets.find((item) => item.id === assetId);
    if (!asset) return;
    const track = project.tracks.find((item) => asset.kind === 'audio' ? item.kind === 'audio' : item.kind === 'video');
    if (!track) { setNotice('Add a matching timeline track first.'); return; }
    const start = project.clips.filter((clip) => clip.trackId === track.id).reduce((end, clip) => Math.max(end, clip.start + clip.duration), 0);
    const clip: TimelineClip = { id: crypto.randomUUID(), assetId, trackId: track.id, start, duration: asset.kind === 'audio' ? 8 : 4, sourceOffset: 0 };
    commit({ ...project, clips: [...project.clips, clip] }); setSelectedAssetId(assetId); setSelectedClipId(clip.id); setPreviewMode('timeline'); setPlayhead(clip.start); setNotice(`${asset.name} added to ${track.name}.`);
  }
  async function saveDraft() {
    localStorage.setItem(`frameforge:${project.project.id}`, JSON.stringify(project)); setSaved(true);
    if (sessionStorage.getItem('frameforge:access-token')) {
      try { await persistCloudProject(project); setCloudConflict(''); setNotice('Draft and uploaded media references saved on this device and to your account. Local-only media remains on this device.'); }
      catch (error) { if (error instanceof ApiError && error.status === 409) setCloudConflict(error.message); else setNotice(`Saved on this device. Cloud save failed: ${(error as Error).message}`); }
    } else setNotice('Draft saved on this device. Sign in from the account menu to save to your account.');
  }
  async function submitAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setAuthBusy(true); setAuthError('');
    try {
      const user = await authenticate(authMode, email, password); setCurrentUser(user); sessionStorage.setItem('frameforge:user', JSON.stringify(user));
      const userProjectId = localStorage.getItem(cloudProjectKey(user.id, project.project.id)) ?? (currentUser?.id === user.id ? cloudProjectId : '');
      const knownRevision = Number(localStorage.getItem(cloudRevisionKey(user.id, project.project.id)));
      if (userProjectId) {
        setCloudProjectId(userProjectId);
        if (Number.isInteger(knownRevision) && knownRevision > 0) {
          setCloudProjectRevision(knownRevision);
          cloudProjectRevisionRef.current = knownRevision;
        }
      }
      if (userProjectId && (!Number.isInteger(knownRevision) || knownRevision < 1)) {
        const remote = await getCloudProject(userProjectId);
        setCloudProjectId(remote.id);
        setCloudProjectRevision(remote.revision);
        cloudProjectRevisionRef.current = remote.revision;
        setCloudConflict('This account project has no saved revision on this device. Choose reload or explicitly keep your local version before cloud sync continues.');
        setAccountOpen(false); setPassword(''); setNotice(`Signed in as ${user.email}. Resolve the project sync choice before cloud autosave resumes.`);
        return;
      }
      const savedProject = userProjectId
        ? await saveCloudProject(project.project.name, project, userProjectId, knownRevision)
        : await saveCloudProject(project.project.name, project);
      setCloudProjectId(savedProject.id);
      setCloudProjectRevision(savedProject.revision);
      cloudProjectRevisionRef.current = savedProject.revision;
      lastSyncedCloudDocumentRef.current = { id: savedProject.id, document: JSON.stringify(project) };
      localStorage.setItem(cloudProjectKey(user.id, project.project.id), savedProject.id);
      localStorage.setItem(cloudRevisionKey(user.id, project.project.id), String(savedProject.revision));
      setCloudConflict('');
      setAccountOpen(false); setPassword(''); setNotice(`Signed in as ${user.email}; project synced.`);
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        setCloudConflict(error.message);
        setAccountOpen(false); setPassword('');
      } else setAuthError((error as Error).message);
    }
    finally { setAuthBusy(false); }
  }
  function signOut() { sessionStorage.removeItem('frameforge:access-token'); sessionStorage.removeItem('frameforge:user'); setCurrentUser(null); setCloudProjectId(''); setCloudProjectRevision(null); cloudProjectRevisionRef.current = null; lastSyncedCloudDocumentRef.current = null; setCloudConflict(''); setAccountOpen(false); setAdminPanelOpen(false); setNotice('Signed out. This device draft remains available.'); }
  function startNewProject() {
    localStorage.setItem(`frameforge:${project.project.id}`, JSON.stringify(project));
    setProject(makeProject()); setSelectedAssetId(null); setSelectedClipId(null); setPlaying(false); setPreviewMode('asset'); setPlayhead(0); setCloudProjectId(''); setCloudProjectRevision(null); cloudProjectRevisionRef.current = null; lastSyncedCloudDocumentRef.current = null; setCloudConflict(''); setProjectMenuOpen(false); setSaved(false);
  }
  async function duplicateCurrentProject() {
    const duplicate = structuredClone(project);
    duplicate.project = { id: crypto.randomUUID(), name: `${project.project.name} copy` };
    localStorage.setItem(`frameforge:${project.project.id}`, JSON.stringify(project));
    localStorage.setItem(`frameforge:${duplicate.project.id}`, JSON.stringify(duplicate));
    setProject(duplicate);
    setSelectedAssetId(null);
    setSelectedClipId(null);
    setPlaying(false);
    setPlayhead(0);
    setPreviewMode(duplicate.clips.length ? 'timeline' : 'asset');
    setCloudProjectId(''); setCloudProjectRevision(null); cloudProjectRevisionRef.current = null; lastSyncedCloudDocumentRef.current = null; setCloudConflict('');
    setProjectMenuOpen(false);
    setSaved(true);
    if (currentUser && sessionStorage.getItem('frameforge:access-token')) {
      try {
        const savedProject = await persistCloudProject(duplicate, '');
        localStorage.setItem(cloudProjectKey(currentUser.id, duplicate.project.id), savedProject.id);
        setNotice(`Created a copy of “${project.project.name}” and synced it to your account.`);
      } catch (error) {
        setNotice(`Project copy is saved on this device. Cloud sync failed: ${(error as Error).message}`);
      }
    } else {
      setNotice(`Created “${duplicate.project.name}” on this device. Media files remain shared with the original project.`);
    }
  }
  function openLocalProject(id: string) {
    try {
      const savedProject = localStorage.getItem(`frameforge:${id}`);
      if (!savedProject) throw new Error('Project draft not found on this device.');
      const restored = parseProjectDocument(JSON.parse(savedProject));
      lastSyncedCloudDocumentRef.current = null;
      const mappedCloudId = currentUser ? localStorage.getItem(cloudProjectKey(currentUser.id, id)) ?? '' : '';
      const storedRevision = currentUser && mappedCloudId ? Number(localStorage.getItem(cloudRevisionKey(currentUser.id, id))) : NaN;
      const revision = Number.isInteger(storedRevision) && storedRevision > 0 ? storedRevision : null;
      setProject(restored); setSelectedAssetId(null); setSelectedClipId(null); setPlaying(false); setPreviewMode('asset'); setPlayhead(0); setCloudProjectId(mappedCloudId); setCloudProjectRevision(revision); cloudProjectRevisionRef.current = revision;
      setCloudConflict(mappedCloudId && revision == null ? 'This account project has no saved revision on this device. Choose reload or explicitly keep your local version before cloud sync continues.' : '');
      setProjectMenuOpen(false); setSaved(true);
    }
    catch (error) { setNotice((error as Error).message); }
  }
  function removeLocalProject(item: { id: string; name: string }) {
    if (item.id === project.project.id || deletingLocalProjectId) return;
    if (!window.confirm(`Delete “${item.name}” from this device? Any account copy remains in your account.`)) return;
    setDeletingLocalProjectId(item.id);
    try {
      localStorage.removeItem(`frameforge:${item.id}`);
      if (currentUser) {
        localStorage.removeItem(cloudProjectKey(currentUser.id, item.id));
        localStorage.removeItem(cloudRevisionKey(currentUser.id, item.id));
      }
      const next = localProjects.filter((entry) => entry.id !== item.id);
      setLocalProjects(next);
      localStorage.setItem('frameforge:projects-index', JSON.stringify(next));
      setNotice(`Deleted “${item.name}” from this device. Account copies are unchanged.`);
    } catch (error) {
      setNotice(`Could not delete this local draft: ${(error as Error).message}`);
    } finally {
      setDeletingLocalProjectId('');
    }
  }
  async function openCloudProject(id: string) {
    setOpeningCloudProjectId(id);
    try {
      const remote = await getCloudProject(id);
      const restored = parseProjectDocument(remote.document);
      lastSyncedCloudDocumentRef.current = { id: remote.id, document: JSON.stringify(restored) };
      localStorage.setItem(`frameforge:${project.project.id}`, JSON.stringify(project));
      setProject(restored);
      setSelectedAssetId(null);
      setSelectedClipId(null);
      setPlaying(false);
      setPreviewMode('asset');
      setPlayhead(0);
      setCloudProjectId(remote.id);
      rememberCloudRevision(restored.project.id, remote.revision);
      setCloudConflict('');
      if (currentUser) localStorage.setItem(cloudProjectKey(currentUser.id, restored.project.id), remote.id);
      setProjectMenuOpen(false);
      setSaved(true);
      setNotice(`Opened "${remote.name}". Cloud media restores when selected; local-only media must be reimported on another device.`);
    } catch (error) {
      setNotice(`Could not open account project: ${(error as Error).message}`);
    } finally {
      setOpeningCloudProjectId('');
    }
  }
  async function removeCloudProject(item: CloudProject) {
    const localCopyRemains = localStorage.getItem(`frameforge:${project.project.id}`) !== null;
    const activeProject = cloudProjectId === item.id;
    const detail = activeProject && !localCopyRemains
      ? `Delete “${item.name}” from your account? The current editor draft will remain open on this device but will no longer sync.`
      : `Delete “${item.name}” from your account? Any local draft on this device remains available.`;
    if (!window.confirm(detail)) return;
    setDeletingCloudProjectId(item.id);
    setCloudProjectsError('');
    try {
      await deleteCloudProject(item.id);
      setCloudProjects((items) => items.filter((projectItem) => projectItem.id !== item.id));
      if (activeProject) {
        setCloudProjectId(''); setCloudProjectRevision(null); cloudProjectRevisionRef.current = null; setCloudConflict('');
        if (currentUser) {
          localStorage.removeItem(cloudProjectKey(currentUser.id, project.project.id));
          localStorage.removeItem(cloudRevisionKey(currentUser.id, project.project.id));
        }
      }
      setNotice(`Deleted “${item.name}” from your account. The local device draft remains.`);
    } catch (error) {
      setCloudProjectsError(`Could not delete project: ${(error as Error).message}`);
    } finally {
      setDeletingCloudProjectId('');
    }
  }
  async function removeCloudMedia(asset: MediaAsset) {
    if (!asset.cloudId || deletingCloudMediaId) return;
    const confirmed = window.confirm(`Delete the uploaded copy of “${asset.name}” from your account? The local device copy stays in this project. Other account projects that reference this file may need to re-upload it.`);
    if (!confirmed) return;
    setDeletingCloudMediaId(asset.cloudId);
    const localOnlyProject = { ...project, assets: project.assets.map((item) => item.id === asset.id ? { ...item, cloudId: undefined } : item) };
    let cloudProjectDetached = false;
    try {
      if (cloudProjectId) {
        await persistCloudProject(localOnlyProject);
        cloudProjectDetached = true;
      }
      await deleteCloudMedia(asset.cloudId);
      commit(localOnlyProject);
      setCloudMedia((items) => items.filter((item) => item.id !== asset.cloudId));
      setNotice(`Deleted the account copy of “${asset.name}”. Its local copy remains in this project.`);
    } catch (error) {
      let restoreFailed = false;
      if (cloudProjectDetached && cloudProjectId) {
        try { await persistCloudProject(project); }
        catch { restoreFailed = true; }
      }
      if (error instanceof ApiError && error.status === 409) setCloudConflict(error.message);
      else setNotice(`Could not delete the account copy of “${asset.name}”: ${(error as Error).message}${restoreFailed ? ' The cloud project could not be rolled back; save it again to synchronize.' : ''}`);
    } finally {
      setDeletingCloudMediaId('');
    }
  }
  async function reloadCloudConflict() {
    if (!cloudProjectId || resolvingCloudConflict) return;
    setResolvingCloudConflict(true);
    try {
      const remote = await getCloudProject(cloudProjectId);
      const restored = parseProjectDocument(remote.document);
      lastSyncedCloudDocumentRef.current = { id: remote.id, document: JSON.stringify(restored) };
      localStorage.setItem(`frameforge:${project.project.id}`, JSON.stringify(project));
      localStorage.setItem('frameforge:last-project', JSON.stringify(project));
      setProject(restored);
      setSelectedAssetId(null);
      setSelectedClipId(null);
      setSelectedImageLayerId(null);
      setPlaying(false);
      setPreviewMode(restored.clips.length ? 'timeline' : 'asset');
      setPlayhead(0);
      rememberCloudRevision(restored.project.id, remote.revision);
      if (currentUser) localStorage.setItem(cloudProjectKey(currentUser.id, restored.project.id), remote.id);
      setCloudConflict('');
      setSaved(true);
      setNotice(`Reloaded the latest account copy of “${remote.name}”. Your previous device draft remains saved locally.`);
    } catch (error) {
      setNotice(`Could not reload the account project: ${(error as Error).message}`);
    } finally {
      setResolvingCloudConflict(false);
    }
  }
  async function keepLocalCloudConflict() {
    if (!cloudProjectId || resolvingCloudConflict) return;
    setResolvingCloudConflict(true);
    try {
      const latest = await getCloudProject(cloudProjectId);
      const backup = await createCloudProjectVersion(cloudProjectId);
      const savedProject = await saveCloudProject(project.project.name, project, cloudProjectId, latest.revision);
      setCloudVersions((versions) => [backup, ...versions.filter((item) => item.id !== backup.id)]);
      rememberCloudRevision(project.project.id, savedProject.revision);
      lastSyncedCloudDocumentRef.current = { id: savedProject.id, document: JSON.stringify(project) };
      if (currentUser) localStorage.setItem(cloudProjectKey(currentUser.id, project.project.id), savedProject.id);
      setCloudConflict('');
      setSaved(true);
      setNotice(`Kept this device version. The displaced account copy is saved as version ${backup.version_number}.`);
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) setCloudConflict(error.message);
      else setNotice(`Could not keep the local version: ${(error as Error).message}`);
    } finally {
      setResolvingCloudConflict(false);
    }
  }
  function keepLocalOnlyAfterConflict() {
    if (currentUser) {
      localStorage.removeItem(cloudProjectKey(currentUser.id, project.project.id));
      localStorage.removeItem(cloudRevisionKey(currentUser.id, project.project.id));
    }
    setCloudProjectId('');
    setCloudProjectRevision(null);
    cloudProjectRevisionRef.current = null;
    lastSyncedCloudDocumentRef.current = null;
    setCloudConflict('');
    setSaved(true);
    setNotice('Kept this project as a local draft. It is no longer linked to the account copy.');
  }
  async function saveProjectVersion() {
    if (!cloudProjectId || !currentUser || !sessionStorage.getItem('frameforge:access-token')) {
      setNotice('Sign in and save this project to your account before creating a version.');
      return;
    }
    setSavingVersion(true);
    try {
      await persistCloudProject(project);
      const version = await createCloudProjectVersion(cloudProjectId);
      setCloudVersions((versions) => [version, ...versions.filter((item) => item.id !== version.id)]);
      setNotice(`Saved version ${version.version_number} to your account.`);
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) setCloudConflict(error.message);
      else setNotice(`Could not save project version: ${(error as Error).message}`);
    } finally {
      setSavingVersion(false);
    }
  }
  async function restoreProjectVersion(version: CloudProjectVersion) {
    if (!cloudProjectId || !window.confirm(`Restore version ${version.version_number} of “${version.name}”? Current edits are saved locally first.`)) return;
    if (cloudProjectRevisionRef.current == null) {
      setCloudConflict('This project has no saved revision on this device. Resolve the project sync choice before restoring a version.');
      return;
    }
    setRestoringVersionId(version.id);
    try {
      localStorage.setItem(`frameforge:${project.project.id}`, JSON.stringify(project));
      localStorage.setItem('frameforge:last-project', JSON.stringify(project));
      const restored = await restoreCloudProjectVersion(cloudProjectId, version.id, cloudProjectRevisionRef.current);
      const document = parseProjectDocument(restored.document);
      rememberCloudRevision(document.project.id, restored.revision);
      lastSyncedCloudDocumentRef.current = { id: restored.id, document: JSON.stringify(document) };
      setCloudConflict('');
      setProject(document);
      setSelectedAssetId(null);
      setSelectedClipId(null);
      setSelectedImageLayerId(null);
      setPreviewMode(document.clips.length ? 'timeline' : 'asset');
      setPlayhead(0);
      setCloudProjects((items) => items.map((item) => item.id === restored.id ? restored : item));
      localStorage.setItem(`frameforge:${document.project.id}`, JSON.stringify(document));
      if (currentUser) localStorage.setItem(cloudProjectKey(currentUser.id, document.project.id), restored.id);
      setNotice(`Restored version ${version.version_number}.`);
      setProjectMenuOpen(false);
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) setCloudConflict(error.message);
      else setNotice(`Could not restore project version: ${(error as Error).message}`);
    } finally {
      setRestoringVersionId('');
    }
  }
  function renameProject() {
    const name = window.prompt('Project name', project.project.name)?.trim();
    if (name) commit({ ...project, project: { ...project.project, name: name.slice(0, 120) } });
    setProjectMenuOpen(false);
  }
  function downloadExport(blob: Blob, filename: string) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function exportFilename(extension: string) {
    const safeName = project.project.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'frameforge-project';
    return `${safeName}.${extension}`;
  }
  function downloadProjectFile() {
    downloadExport(new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' }), exportFilename('frameforge.json'));
    setNotice('Editable project file downloaded.');
  }
  async function startVideoExport() {
    const controller = new AbortController();
    exportAbort.current = controller;
    setExporting(true);
    setExportProgress(0);
    setExportError('');
    try {
      const pixels = project.canvas.width * project.canvas.height;
      const bitsPerPixel = videoQuality === 'max' ? 0.2 : videoQuality === 'high' ? 0.12 : 0.07;
      const videoBitsPerSecond = Math.round(Math.min(80_000_000, Math.max(1_000_000, pixels * project.canvas.fps * bitsPerPixel)));
      const blob = await renderProjectVideo(project, setExportProgress, controller.signal, { format: videoFormat, videoBitsPerSecond });
      const extension = blob.type?.startsWith('video/mp4') ? 'mp4' : videoFormat;
      downloadExport(blob, exportFilename(extension));
      setExportOpen(false);
      setNotice(`Rendered video downloaded as ${extension === 'mp4' ? 'MP4' : 'WebM'}.`);
    } catch (error) {
      if (controller.signal.aborted) setExportError('Export cancelled.');
      else setExportError((error as Error).message);
    } finally {
      if (exportAbort.current === controller) exportAbort.current = null;
      setExporting(false);
    }
  }
  async function startImageExport() {
    const asset = selectedAsset?.kind === 'image' ? selectedAsset : project.assets.find((item) => project.imageLayers.some((layer) => layer.assetId === item.id)) ?? null;
    if (!project.imageLayers.length && asset?.kind !== 'image') return;
    setExportingImage(true);
    try {
      const extension = imageExportType === 'image/jpeg' ? 'jpg' : imageExportType === 'image/webp' ? 'webp' : 'png';
      const blob = await renderEditedImage(asset, project, imageExportType);
      const composition = project.imageLayers.length > 0;
      const safeName = (composition || !asset ? project.project.name : asset.name.replace(/\.[^.]+$/, '')).replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-|-$/g, '') || 'image';
      downloadExport(blob, `${safeName}-edited.${extension}`);
      setNotice(composition
        ? `Layered composition downloaded as ${extension.toUpperCase()} at ${project.canvas.width} × ${project.canvas.height}.`
        : `Edited image downloaded as ${extension.toUpperCase()} at its original dimensions.`);
    } catch (error) {
      setNotice(`Image export failed: ${(error as Error).message}`);
    } finally {
      setExportingImage(false);
    }
  }

  const toolTitle: Record<ToolId, string> = { media: 'Project media', image: 'Image layers', audio: 'Audio library', text: 'Typography', captions: 'Captions', elements: 'Elements', effects: 'Effects', transitions: 'Transitions', ai: 'AI studio' };

  const graphicsTrackId = project.tracks.find((track) => track.kind === 'text')?.id;
  const graphicItems = (() => {
    const items = [
      ...project.textOverlays.map((overlay) => ({ type: 'overlay' as const, id: overlay.id, start: overlay.start, duration: overlay.duration, label: overlay.text, tone: overlay.kind, selected: overlay.id === selectedTextOverlayId })),
      ...project.elements.map((element) => ({ type: 'element' as const, id: element.id, start: element.start, duration: element.duration, label: element.sticker ? element.sticker.emoji : shapeLabels[element.shape!.kind], tone: 'element', selected: element.id === selectedElementId })),
    ].sort((a, b) => a.start - b.start);
    // Greedy interval packing so overlapping graphics stack into rows instead of hiding each other.
    const rowEnds: number[] = [];
    const placed = items.map((item) => {
      let row = rowEnds.findIndex((end) => end <= item.start + 1e-6);
      if (row < 0) { row = rowEnds.length; rowEnds.push(0); }
      rowEnds[row] = item.start + item.duration;
      return { ...item, row };
    });
    return { placed, rows: Math.max(1, rowEnds.length) };
  })();

  if (adminPanelOpen && currentUser?.is_admin) return <AdminPanel email={currentUser.email} onBack={() => setAdminPanelOpen(false)} onSignOut={signOut}/>;

  return <main className="studio">
    <header className="topbar">
      <div className="brand"><span className="brand-mark"><Clapperboard size={15}/></span><span>frameforge</span><span className="brand-divider"/><span className="studio-label">STUDIO</span></div>
      <div className="project-name">
        <button className="name-button" onClick={() => setProjectMenuOpen((open) => !open)}>{project.project.name}<ChevronDown size={13}/></button>
        {projectMenuOpen && <div className="project-menu">
          <div className="project-menu-label">CURRENT PROJECT</div>
          <button className="project-menu-action" onClick={renameProject}>Rename project</button>
          <button className="project-menu-action" onClick={() => void duplicateCurrentProject()}><Copy size={13}/>Duplicate project</button>
          <button className="project-menu-action" onClick={startNewProject}><Plus size={13}/>New project</button>
          {currentUser && cloudProjectId && <>
            <button className="project-menu-action" disabled={savingVersion || restoringVersionId !== ''} onClick={() => void saveProjectVersion()}><Copy size={13}/>{savingVersion ? 'Saving version…' : 'Save version'}</button>
            <div className="project-menu-label recent-label">VERSION HISTORY</div>
            {cloudVersionsLoading ? <div className="cloud-project-message">Loading versions…</div> : cloudVersionsError ? <div className="cloud-project-message error" role="alert">{cloudVersionsError}</div> : cloudVersions.length ? cloudVersions.map((version) => <div className="project-version-row" key={version.id}><span><strong>v{version.version_number} · {version.name}</strong><small>{new Date(version.created_at).toLocaleString()}</small></span><button className="cloud-project-delete" aria-label={`Restore version ${version.version_number}`} disabled={restoringVersionId !== '' || savingVersion} onClick={() => void restoreProjectVersion(version)}>{restoringVersionId === version.id ? '…' : '↶'}</button></div>) : <div className="cloud-project-message">No saved versions yet.</div>}
          </>}
          {localProjects.length > 0 && <>
            <div className="project-menu-label recent-label">ON THIS DEVICE</div>
            {localProjects.slice(0, 5).map((item) => <div className="cloud-project-row" key={item.id}><button className={`local-project-item ${item.id === project.project.id ? 'current' : ''}`} disabled={openingCloudProjectId !== '' || deletingLocalProjectId !== ''} onClick={() => openLocalProject(item.id)}><span>{item.name}</span><small>{new Date(item.updatedAt).toLocaleDateString()}</small></button><button className="cloud-project-delete" aria-label={`Delete local draft ${item.name}`} title={item.id === project.project.id ? 'Open another project before deleting this draft' : 'Delete local draft'} disabled={item.id === project.project.id || deletingLocalProjectId !== '' || openingCloudProjectId !== ''} onClick={() => removeLocalProject(item)}><Trash2 size={13}/></button></div>)}
          </>}
          {currentUser && <>
            <div className="project-menu-label recent-label">IN YOUR ACCOUNT</div>
            {cloudProjectsLoading ? <div className="cloud-project-message">Loading account projects…</div> : cloudProjectsError ? <div className="cloud-project-message error" role="alert">{cloudProjectsError}</div> : cloudProjects.length > 0 ? cloudProjects.map((item) => <div className={`cloud-project-row ${item.id === cloudProjectId ? 'current' : ''}`} key={item.id}><button className="local-project-item" disabled={openingCloudProjectId !== '' || deletingCloudProjectId !== ''} onClick={() => void openCloudProject(item.id)}><span>{openingCloudProjectId === item.id ? 'Opening…' : deletingCloudProjectId === item.id ? 'Deleting…' : item.name}</span><small>{new Date(item.updated_at).toLocaleDateString()}</small></button><button className="cloud-project-delete" aria-label={`Delete account project ${item.name}`} disabled={openingCloudProjectId !== '' || deletingCloudProjectId !== ''} onClick={() => void removeCloudProject(item)}><Trash2 size={13}/></button></div>) : <div className="cloud-project-message">No account projects yet.</div>}
          </>}
        </div>}
        <span className={`save-indicator ${saved ? '' : 'unsaved'}`}><Cloud size={13}/>{saved ? 'All changes saved' : 'Unsaved changes'}</span>
      </div>
      <div className="top-actions">{currentUser?.is_admin && <button className="admin-launch-button" onClick={() => setAdminPanelOpen(true)}><Building2 size={14}/>Admin</button>}<button className="icon-button" title="Undo · Ctrl Z" onClick={undo}><Undo2 size={16}/></button><button className="icon-button" title="Redo · Ctrl Shift Z" onClick={redo}><Redo2 size={16}/></button><span className="top-divider"/><button className="icon-button" title="Help"><CircleHelp size={16}/></button><button className="avatar" aria-label="Account" onClick={() => { setAuthError(''); setAccountOpen(true); }}>{currentUser ? currentUser.email.slice(0, 1).toUpperCase() : 'A'}</button><button className="export-button" onClick={() => { setExportError(''); setExportOpen(true); }}><Download size={15}/>Export</button></div>
    </header>
    <section className="workspace">
      <nav className="tool-rail" aria-label="Creative tools">
        <div className="rail-top"><button className="rail-project" title="Project files"><FolderOpen size={17}/></button><span className="rail-separator"/></div>
        {tools.map(({ id, label, icon: Icon }) => <button key={id} className={`tool-button ${activeTool === id ? 'selected' : ''}`} onClick={() => { setActiveTool(id); if (id === 'captions' || id === 'text' || id === 'transitions' || id === 'elements') setPreviewMode('timeline'); if (id === 'image' && !selectedImageLayerId) setSelectedImageLayerId(project.imageLayers.at(-1)?.id ?? null); }} aria-pressed={activeTool === id}><Icon size={18}/><span>{label}</span></button>)}
        <div className="rail-bottom"><button className="tool-button" title="Settings"><Settings2 size={18}/><span>Settings</span></button></div>
      </nav>

      <aside className="library-panel">
        <div className="panel-heading"><div><span className="eyebrow">WORKSPACE</span><h1>{toolTitle[activeTool]}</h1></div><button className="icon-button subtle" title="Collapse panel"><PanelLeftClose size={16}/></button></div>
        <div className="search-box"><span>⌕</span><input aria-label="Search media" placeholder={`Search ${activeToolInfo.label.toLowerCase()}`} /><kbd>⌘ K</kbd></div>
        {activeTool === 'media' ? <>
          <div className="media-tabs"><button className={`tab ${mediaLibraryTab === 'project' ? 'active' : ''}`} onClick={() => setMediaLibraryTab('project')}>Library <span>{project.assets.length}</span></button><button className={`tab ${mediaLibraryTab === 'cloud' ? 'active' : ''}`} onClick={() => setMediaLibraryTab('cloud')}>Cloud <span>{currentUser ? cloudMedia.length : '↗'}</span></button></div>
          {mediaLibraryTab === 'project' ? <>
            <button className="import-card" disabled={importingMedia} onClick={() => fileRef.current?.click()}><span className="upload-icon"><Upload size={18}/></span><strong>{importingMedia ? 'Adding media…' : 'Import media'}</strong><span>Video, image, and audio files</span><kbd>⌘ I</kbd></button>
            <input ref={fileRef} type="file" accept="video/*,image/*,audio/*" multiple hidden disabled={importingMedia} onChange={(event) => importFiles(event.target.files)} />
            <div className="asset-filter"><span>PROJECT MEDIA</span><button>Recent <ChevronDown size={12}/></button></div>
            {project.assets.length ? <div className="asset-list">{project.assets.map((asset) => <div className={`asset-row ${selectedAssetId === asset.id ? 'asset-selected' : ''}`} key={asset.id} onClick={() => { setSelectedAssetId(asset.id); setSelectedClipId(null); setPreviewMode('asset'); setPlayhead(0); setPlaying(false); }}><div className={`asset-thumb ${asset.kind}`}>{asset.kind === 'audio' ? <Music2 size={15}/> : asset.kind === 'image' ? <Image size={15}/> : <Film size={15}/>}</div><div className="asset-meta"><strong>{asset.name}</strong><span>{asset.kind} · {((asset.size ?? 0) / 1048576).toFixed(1)} MB</span></div>{asset.cloudId && <button className="cloud-media-delete" aria-label={`Delete cloud media ${asset.name}`} title="Delete uploaded copy from your account" disabled={deletingCloudMediaId !== ''} onClick={(event) => { event.stopPropagation(); void removeCloudMedia(asset); }}>{deletingCloudMediaId === asset.cloudId ? '…' : <Trash2 size={13}/>}</button>}<button className="mini-add" title="Add to timeline" onClick={(event) => { event.stopPropagation(); addAssetToTimeline(asset.id); }}><Plus size={15}/></button></div>)}</div> : <div className="empty-media"><div className="empty-stack"><Image size={18}/><Music2 size={17}/><Film size={18}/></div><strong>Your library is ready</strong><p>Bring in footage, images, or audio to begin building your story.</p><button onClick={() => fileRef.current?.click()}><Plus size={14}/>Add your first media</button></div>}
            <div className="storage-meter"><div><span>LOCAL PROJECT</span><MoreHorizontal size={15}/></div><div className="meter"><i style={{ width: `${Math.min(100, project.assets.reduce((sum, asset) => sum + (asset.size ?? 0), 0) / (500 * 1048576) * 100)}%` }}/></div><small>{(project.assets.reduce((sum, asset) => sum + (asset.size ?? 0), 0) / 1048576).toFixed(1)} MB on this device</small></div>
          </> : <div className="cloud-media-library">
            {!currentUser ? <div className="cloud-library-empty"><Cloud size={18}/><strong>Sign in to browse account media</strong><p>Uploaded files from your account will appear here.</p><button onClick={() => setAccountOpen(true)}>Sign in</button></div>
              : cloudMediaLoading ? <div className="cloud-project-message">Loading account media…</div>
                : cloudMediaError ? <div className="cloud-project-message error" role="alert">{cloudMediaError}<button className="cloud-media-add" onClick={() => setCloudMediaReload((value) => value + 1)}>Retry</button></div>
                  : cloudMedia.length ? cloudMedia.map((item) => {
                    const added = project.assets.some((asset) => asset.cloudId === item.id);
                    const kind = item.mime_type.startsWith('audio/') ? 'audio' : item.mime_type.startsWith('image/') ? 'image' : 'video';
                    return <div className="cloud-media-row" key={item.id}><div className={`asset-thumb ${kind}`}>{kind === 'audio' ? <Music2 size={15}/> : kind === 'image' ? <Image size={15}/> : <Film size={15}/>}</div><div className="asset-meta"><strong>{item.name}</strong><span>{kind} · {(item.size / 1048576).toFixed(1)} MB</span></div><button className="cloud-media-add" disabled={addingCloudMediaId !== '' || added} onClick={() => void addCloudMediaToProject(item)}>{addingCloudMediaId === item.id ? 'Adding…' : added ? 'Added' : <><Plus size={13}/>Add</>}</button></div>;
                  })
                    : <div className="cloud-library-empty"><Cloud size={18}/><strong>No account media yet</strong><p>Import files while signed in to store them with your account.</p></div>}
          </div>}
        </> : activeTool === 'image' ? <div className="image-studio-panel">
          <div className="effects-intro"><span className="eyebrow">EDITABLE COMPOSITION</span><p>Image layers stay separate in the project. Reorder, hide, transform, and blend them on the canvas. Select a layer, then use arrow keys to nudge it; hold Shift for larger steps.</p></div>
          <div className="image-tool-picker" role="radiogroup" aria-label="Image tool">
            {([['move', 'Move', 'V', Move], ['marquee', 'Marquee', 'M', SquareDashed], ['ellipse', 'Ellipse', 'Shift M', CircleDashed], ['lasso', 'Lasso', 'L', Lasso], ['wand', 'Magic wand', 'W', Wand], ['brush', 'Brush', 'B', Brush], ['eraser', 'Eraser', 'E', Eraser], ['bucket', 'Bucket', 'G', PaintBucket], ['gradient', 'Gradient', 'Shift G', Blend], ['eyedropper', 'Eyedropper', 'I', Pipette], ['hand', 'Hand', 'H', Hand]] as const).map(([id, label, key, Icon]) => <button key={id} role="radio" aria-checked={imageTool === id} aria-label={label} className={`tool-chip ${imageTool === id ? 'selected' : ''}`} title={`${label} (${key})`} onClick={() => setImageTool(id)}><Icon size={13}/><span>{label}</span></button>)}
          </div>
          <div className="color-swatches" aria-label="Colors">
            <label title="Foreground color">Foreground<input aria-label="Foreground color" type="color" value={brush.color} onChange={(event) => setBrush({ ...brush, color: event.target.value })}/></label>
            <label title="Background color">Background<input aria-label="Background color" type="color" value={backgroundColor} onChange={(event) => setBackgroundColor(event.target.value)}/></label>
            <button className="icon-button tiny" aria-label="Swap colors" title="Swap colors (X)" onClick={() => { setBrush({ ...brush, color: backgroundColor }); setBackgroundColor(brush.color); }}><ArrowLeftRight size={13}/></button>
            <button className="icon-button tiny" aria-label="Default colors" title="Default colors (D)" onClick={() => { setBrush({ ...brush, color: '#000000' }); setBackgroundColor('#ffffff'); }}><RotateCcw size={13}/></button>
          </div>
          {(imageTool === 'marquee' || imageTool === 'ellipse' || imageTool === 'lasso') && <p className="tool-hint">Drag on the canvas to select. Hold Shift to add, Alt to subtract, or press Shift while dragging to keep it square or round. Click outside to deselect.</p>}
          {(imageTool === 'wand' || imageTool === 'bucket') && <section className="brush-settings" aria-label="Fill settings">
            <label>Tolerance <output>{fillTolerance}</output><input aria-label="Tolerance" type="range" min="0" max="255" step="1" value={fillTolerance} onChange={(event) => setFillTolerance(Number(event.target.value))}/></label>
            <label className="creative-check"><input aria-label="Contiguous" type="checkbox" checked={fillContiguous} onChange={(event) => setFillContiguous(event.target.checked)}/> Contiguous</label>
            <small>{imageTool === 'wand' ? 'Click a color on the selected layer to select similar pixels.' : 'Click the selected layer to fill similar pixels with the foreground color, within the selection if there is one.'}</small>
          </section>}
          {imageTool === 'gradient' && <section className="brush-settings" aria-label="Gradient settings">
            <label>Type<select aria-label="Gradient type" value={gradientKind} onChange={(event) => setGradientKind(event.target.value as 'linear' | 'radial')}><option value="linear">Linear</option><option value="radial">Radial</option></select></label>
            <small>Drag on the canvas: foreground → background color, within the selection if there is one.</small>
          </section>}
          {imageTool === 'eyedropper' && <p className="tool-hint">Click the canvas to pick the foreground color from the visible image.</p>}
          {imageTool === 'hand' && <p className="tool-hint">Drag to pan. Ctrl + and Ctrl − zoom, Ctrl 0 fits the canvas.</p>}
          {selection && <section className="selection-actions" aria-label="Selection">
            <strong>Selection</strong>
            <button className="tool-chip" onClick={() => setSelection(null)} title="Deselect (Ctrl D)">Deselect</button>
            <button className="tool-chip" onClick={invertSelection} title="Invert (Ctrl Shift I)">Invert</button>
            <button className="tool-chip" onClick={() => void editLayerPixels((canvas, mask) => clearPixels(canvas, mask), 'Cleared selected pixels')} title="Delete">Delete pixels</button>
            <button className="tool-chip" onClick={() => void editLayerPixels((canvas, mask) => fillPixels(canvas, brush.color, mask), 'Filled')} title="Fill with foreground (Alt Backspace)">Fill</button>
            <button className="tool-chip" onClick={() => void layerViaCopy()} title="Layer via copy (Ctrl J)">Layer via copy</button>
          </section>}
          {(imageTool === 'brush' || imageTool === 'eraser') && <section className="brush-settings" aria-label="Brush settings">
            <label>Size <output>{brush.size}px</output><input aria-label="Brush size" type="range" min="1" max="400" step="1" value={brush.size} onChange={(event) => setBrush({ ...brush, size: Number(event.target.value) })}/></label>
            <label>Hardness <output>{Math.round(brush.hardness * 100)}%</output><input aria-label="Brush hardness" type="range" min="0" max="1" step="0.01" value={brush.hardness} onChange={(event) => setBrush({ ...brush, hardness: Number(event.target.value) })}/></label>
            <label>Opacity <output>{Math.round(brush.opacity * 100)}%</output><input aria-label="Brush opacity" type="range" min="0.01" max="1" step="0.01" value={brush.opacity} onChange={(event) => setBrush({ ...brush, opacity: Number(event.target.value) })}/></label>
            <small>{!selectedImageLayer ? 'Select or add a layer to paint on it.' : selectedImageLayer.shape || selectedImageLayer.text ? 'Shape and text layers are vectors. Rasterize the layer (in its properties) to paint on it.' : selectedImageLayer.locked ? 'Unlock the layer to paint on it.' : `Painting on “${selectedImageLayer.name}”${selection ? ' inside the selection' : ''}. [ and ] change size; Ctrl+Z undoes a stroke.`}</small>
          </section>}
          <div className="image-layer-toolbar"><strong>Layers · {project.imageLayers.length}</strong><button className="tool-chip" onClick={() => void addPaintLayer()}><Plus size={13}/>New layer</button><button className="tool-chip" aria-label="Add shape layer" aria-expanded={shapePickerOpen} onClick={() => setShapePickerOpen((open) => !open)}><Shapes size={13}/>Shape</button><button className="tool-chip" aria-label="Add text layer" onClick={() => addVectorLayer({ text: defaultText(project.canvas.width) })}><Type size={13}/>Text</button><button className="tool-chip" disabled={!selectedImageLayer} onClick={() => selectedImageLayer && duplicateImageLayer(selectedImageLayer.id)}><Copy size={13}/>Duplicate</button></div>
          {shapePickerOpen && <ShapePicker onPick={(kind) => addVectorLayer({ shape: defaultShape(kind, project.canvas.width) })} label={(kind) => `Add ${shapeLabels[kind]} layer`}/>}
          {!project.imageLayers.length ? <div className="effects-empty">Import an image from Media, or add a blank, shape, or text layer, to start a layered composition.</div> : <div className="image-layer-list">
            {[...project.imageLayers].reverse().map((layer) => <div key={layer.id} className={`image-layer-row ${layer.id === selectedImageLayerId ? 'selected' : ''}`}>
              <button className="image-layer-select" onClick={() => { setSelectedImageLayerId(layer.id); setSelectedAssetId(layer.assetId); setPreviewMode('asset'); }}><span className="image-layer-thumb">{layer.shape ? <Shapes size={14}/> : layer.text ? <Type size={14}/> : <Image size={14}/>}</span><span><strong>{layer.name}</strong><small>{layer.shape ? 'Shape layer' : layer.text ? 'Text layer' : layer.paint ? 'Paint layer' : project.assets.find((asset) => asset.id === layer.assetId)?.name ?? 'Missing image'}</small></span></button>
              <button className="image-layer-icon" aria-label={`${layer.visible ? 'Hide' : 'Show'} ${layer.name}`} onClick={() => updateImageLayer(layer.id, { visible: !layer.visible })}>{layer.visible ? <Eye size={14}/> : <EyeOff size={14}/>}</button>
              <button className="image-layer-icon" aria-label={`${layer.locked ? 'Unlock' : 'Lock'} ${layer.name}`} onClick={() => updateImageLayer(layer.id, { locked: !layer.locked })}>{layer.locked ? <Lock size={14}/> : <Unlock size={14}/>}</button>
              <button className="image-layer-icon" aria-label={`Move ${layer.name} up`} onClick={() => reorderImageLayer(layer.id, 1)}><ArrowUp size={14}/></button>
              <button className="image-layer-icon" aria-label={`Move ${layer.name} down`} onClick={() => reorderImageLayer(layer.id, -1)}><ArrowDown size={14}/></button>
              <button className="image-layer-icon danger" aria-label={`Remove ${layer.name}`} onClick={() => deleteImageLayer(layer.id)}><Trash2 size={14}/></button>
            </div>)}
          </div>}
          {selectedImageLayer && <section className="image-layer-properties">
            <header><span>SELECTED LAYER</span><small>{selectedImageLayer.locked ? 'Locked' : 'Editable'}</small></header>
            <label className="image-layer-field">Layer name<input aria-label="Layer name" value={selectedImageLayer.name} onChange={(event) => updateImageLayer(selectedImageLayer.id, { name: event.target.value })}/></label>
            {selectedImageLayer.shape && <ShapeStyleFields shape={selectedImageLayer.shape} disabled={selectedImageLayer.locked} onChange={(shape) => updateImageLayer(selectedImageLayer.id, { shape })}/>}
            {selectedImageLayer.text && <TextSpecFields text={selectedImageLayer.text} fonts={FONT_FAMILIES} disabled={selectedImageLayer.locked} onChange={(text) => updateImageLayer(selectedImageLayer.id, { text })}/>}
            {(selectedImageLayer.shape || selectedImageLayer.text) && <button className="tool-chip rasterize-button" disabled={selectedImageLayer.locked} onClick={() => void rasterizeLayer(selectedImageLayer.id)}>Rasterize layer (to paint on it)</button>}
            <div className="visual-transform-grid">
              <label>Position X (%)<input aria-label="Layer X" type="number" value={selectedImageLayer.x} disabled={selectedImageLayer.locked} onChange={(event) => updateImageLayer(selectedImageLayer.id, { x: event.currentTarget.valueAsNumber || 0 })}/></label>
              <label>Position Y (%)<input aria-label="Layer Y" type="number" value={selectedImageLayer.y} disabled={selectedImageLayer.locked} onChange={(event) => updateImageLayer(selectedImageLayer.id, { y: event.currentTarget.valueAsNumber || 0 })}/></label>
              <label>Scale (%)<input aria-label="Layer scale" type="number" min="10" max="500" value={Math.round(selectedImageLayer.scale * 100)} disabled={selectedImageLayer.locked} onChange={(event) => updateImageLayer(selectedImageLayer.id, { scale: event.currentTarget.valueAsNumber / 100 })}/></label>
              <label>Rotation<input aria-label="Layer rotation" type="number" value={selectedImageLayer.rotation} disabled={selectedImageLayer.locked} onChange={(event) => updateImageLayer(selectedImageLayer.id, { rotation: event.currentTarget.valueAsNumber })}/></label>
            </div>
            <label className="image-layer-field">Blend mode<select aria-label="Blend mode" value={selectedImageLayer.blendMode} disabled={selectedImageLayer.locked} onChange={(event) => updateImageLayer(selectedImageLayer.id, { blendMode: event.currentTarget.value as ImageLayer['blendMode'] })}>{BLEND_MODES.map((mode) => <option key={mode} value={mode}>{mode.split('-').map((part) => part[0].toUpperCase() + part.slice(1)).join(' ')}</option>)}</select></label>
            <div className="image-flip-row"><button className={`tool-chip ${selectedImageLayer.flipX ? 'selected' : ''}`} aria-pressed={!!selectedImageLayer.flipX} disabled={selectedImageLayer.locked} onClick={() => updateImageLayer(selectedImageLayer.id, { flipX: !selectedImageLayer.flipX })}><FlipHorizontal2 size={13}/>Flip horizontal</button><button className={`tool-chip ${selectedImageLayer.flipY ? 'selected' : ''}`} aria-pressed={!!selectedImageLayer.flipY} disabled={selectedImageLayer.locked} onClick={() => updateImageLayer(selectedImageLayer.id, { flipY: !selectedImageLayer.flipY })}><FlipVertical2 size={13}/>Flip vertical</button></div>
            <label className="image-layer-field">Layer mask<select aria-label="Layer mask" value={selectedImageLayer.mask ?? 'none'} disabled={selectedImageLayer.locked} onChange={(event) => updateImageLayer(selectedImageLayer.id, { mask: event.currentTarget.value as ImageLayer['mask'] })}><option value="none">None</option><option value="ellipse">Ellipse</option></select></label>
            <label className="visual-opacity-label">Opacity <output>{Math.round(selectedImageLayer.opacity * 100)}%</output></label><input aria-label="Layer opacity" type="range" min="0" max="1" step="0.01" disabled={selectedImageLayer.locked} value={selectedImageLayer.opacity} onChange={(event) => updateImageLayer(selectedImageLayer.id, { opacity: Number(event.target.value) })}/>
            <div className="image-crop-heading">NON-DESTRUCTIVE CROP · %</div><div className="visual-transform-grid image-crop-grid">
              {([['cropLeft', 'Crop left'], ['cropTop', 'Crop top'], ['cropRight', 'Crop right'], ['cropBottom', 'Crop bottom']] as const).map(([edge, label]) => <label key={edge}>{label}<input aria-label={label} type="number" min="0" max="95" step="1" value={Math.round(selectedImageLayer[edge] * 100)} disabled={selectedImageLayer.locked} onChange={(event) => updateLayerCrop(selectedImageLayer.id, edge, event.currentTarget.valueAsNumber || 0)}/></label>)}
            </div>
          <LayerAdjustFields adjust={selectedImageLayer.adjust} disabled={selectedImageLayer.locked} onChange={(adjust) => updateImageLayer(selectedImageLayer.id, { adjust })}/>
            <LayerStyleFields style={selectedImageLayer.style} disabled={selectedImageLayer.locked} onChange={(style) => updateImageLayer(selectedImageLayer.id, { style })}/>
          </section>}
          {project.imageLayers.length > 0 && <section className="image-export-row" aria-label="Export composition">
            <select aria-label="Image export format" value={imageExportType} onChange={(event) => setImageExportType(event.target.value as ImageExportType)}><option value="image/png">PNG (transparent)</option><option value="image/jpeg">JPEG</option><option value="image/webp">WebP</option></select>
            <button className="creative-primary" disabled={exportingImage} onClick={() => void startImageExport()}><Download size={14}/>{exportingImage ? 'Rendering…' : 'Export image'}</button>
          </section>}
        </div> : activeTool === 'audio' ? <div className="audio-editor-panel">
          <div className="effects-intro"><span className="eyebrow">CLIP MIXER</span><p>Set the level for an audio-track clip. Track mute is controlled from the timeline.</p></div>
          {selectedClip && selectedClipTrack?.kind === 'audio' ? <section className="audio-clip-control">
            <strong>{project.assets.find((asset) => asset.id === selectedClip.assetId)?.name ?? 'Selected clip'}</strong>
            <label htmlFor="clip-volume">Volume <output>{Math.round((selectedClip.volume ?? 1) * 100)}%</output></label>
            <input id="clip-volume" aria-label="Clip volume" type="range" min="0" max="1" step="0.01" value={selectedClip.volume ?? 1} onChange={(event) => updateClipVolume(Number(event.target.value))}/>
            <label htmlFor="audio-clip-speed">Playback speed <output>{(selectedClip.speed ?? 1).toFixed(2)}×</output></label>
            <input id="audio-clip-speed" aria-label="Audio clip speed" type="range" min={MIN_CLIP_SPEED} max={MAX_CLIP_SPEED} step="0.05" value={selectedClip.speed ?? 1} onChange={(event) => updateClipSpeed(Number(event.target.value))}/>
            <small>Changing audio speed also changes its pitch.</small>
          </section> : <div className="effects-empty">Select a clip on an audio track to adjust its volume.</div>}
        </div> : activeTool === 'effects' ? <div className="effects-panel">
          {selectedClip && selectedClipTrack?.kind === 'video' && project.assets.find((asset) => asset.id === selectedClip.assetId)?.kind !== 'audio' && <section className="visual-clip-control">
            {project.assets.find((asset) => asset.id === selectedClip.assetId)?.kind === 'video' && <>
              <header><span>CLIP SPEED</span><output>{(selectedClip.speed ?? 1).toFixed(2)}×</output></header>
              <input aria-label="Video clip speed" type="range" min={MIN_CLIP_SPEED} max={MAX_CLIP_SPEED} step="0.05" value={selectedClip.speed ?? 1} onChange={(event) => updateClipSpeed(Number(event.target.value))}/>
            </>}
            <header><span>CLIP TRANSFORM</span><button type="button" className="effect-remove" onClick={() => updateVisualTransform({ x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 })}>Reset</button></header>
            <div className="keyframe-toolbar"><span>{selectedClip.keyframes?.length ?? 0} keyframes</span><button type="button" aria-label={selectedKeyframe ? 'Update keyframe' : 'Add keyframe'} onClick={addVisualKeyframe}>{selectedKeyframe ? 'Update keyframe' : 'Add keyframe'} · {selectedKeyframeTime.toFixed(2)}s</button>{selectedKeyframe && <button type="button" aria-label="Remove keyframe" onClick={removeVisualKeyframe}>Remove</button>}</div>
            <div className="visual-transform-grid">
              <label>Position X<input aria-label="Position X" type="number" min="-100000" max="100000" step="1" value={selectedVisualTransform.x} onChange={(event) => updateVisualTransform({ x: event.currentTarget.valueAsNumber })}/></label>
              <label>Position Y<input aria-label="Position Y" type="number" min="-100000" max="100000" step="1" value={selectedVisualTransform.y} onChange={(event) => updateVisualTransform({ y: event.currentTarget.valueAsNumber })}/></label>
              <label>Scale (%)<input aria-label="Scale" type="number" min="10" max="500" step="1" value={Math.round(selectedVisualTransform.scale * 100)} onChange={(event) => updateVisualTransform({ scale: event.currentTarget.valueAsNumber / 100 })}/></label>
              <label>Rotation<input aria-label="Rotation" type="number" min="-3600" max="3600" step="1" value={selectedVisualTransform.rotation} onChange={(event) => updateVisualTransform({ rotation: event.currentTarget.valueAsNumber })}/></label>
            </div>
            <label className="visual-opacity-label" htmlFor="clip-opacity">Opacity <output>{Math.round(selectedVisualTransform.opacity * 100)}%</output></label>
            <input id="clip-opacity" aria-label="Clip opacity" type="range" min="0" max="1" step="0.01" value={selectedVisualTransform.opacity} onChange={(event) => updateVisualTransform({ opacity: Number(event.target.value) })}/>
          </section>}
          <div className="effects-intro"><span className="eyebrow">PREVIEW EFFECTS</span><p>Non-destructive color and lens adjustments for the selected image or video.</p></div>
          {!selectedAsset && <div className="effects-empty">Select an image or video in your media library to apply an effect.</div>}
          {selectedAsset?.kind === 'audio' && <div className="effects-empty">Visual effects apply to images and videos. Select a visual asset to continue.</div>}
          {selectedAsset && selectedAsset.kind !== 'audio' && <>
            <div className="effects-section-label">COLOR ADJUSTMENTS</div>
            <div className="color-adjustments">
              {colorAdjustmentControls.map(({ field, label }) => <label key={field} htmlFor={`color-adjustment-${field}`}>
                <span>{label}<output>{selectedColorAdjustment[field] > 0 ? '+' : ''}{selectedColorAdjustment[field]}</output></span>
                <input id={`color-adjustment-${field}`} aria-label={label} type="range" min="-100" max="100" step="1" value={selectedColorAdjustment[field]} onChange={(event) => updateColorAdjustment({ [field]: Number(event.target.value) })}/>
              </label>)}
              <button className="color-adjustment-reset" onClick={() => updateColorAdjustment(defaultColorAdjustment)}>Reset color</button>
            </div>
            <div className="effects-section-label">ADD EFFECT</div>
            <div className="effect-library">{effectRegistry.map((effect) => {
              const applied = selectedEffects.some((item) => item.type === effect.id);
              return <button key={effect.id} className={`effect-option ${applied ? 'applied' : ''}`} title={effect.description} aria-label={`${applied ? 'Applied: ' : 'Add '}${effect.name}`} disabled={applied} onClick={() => addEffect(effect.id)}><span className={`effect-swatch ${effect.id}`}/><span><strong>{effect.name}</strong><small>{effect.description}</small></span><Plus size={14}/></button>;
            })}</div>
            <div className="effects-section-label applied-label">APPLIED · {selectedEffects.length}</div>
            {selectedEffects.length ? <div className="applied-effects">{selectedEffects.map((effect) => {
              const definition = effectRegistry.find((item) => item.id === effect.type);
              if (!definition) return null;
              return <section className={`applied-effect ${effect.enabled ? '' : 'disabled'}`} key={effect.id}>
                <header><span>{definition.name}</span><button aria-label={`${effect.enabled ? 'Disable' : 'Enable'} ${definition.name}`} aria-pressed={effect.enabled} className={`switch ${effect.enabled ? 'on' : ''}`} onClick={() => updateEffect(effect.id, { enabled: !effect.enabled })}><i/></button><button className="effect-remove" aria-label={`Remove ${definition.name}`} onClick={() => removeEffect(effect.id)}>×</button></header>
                <label htmlFor={`effect-strength-${effect.id}`}>Intensity <output>{effect.strength}%</output></label>
                <input id={`effect-strength-${effect.id}`} aria-label={`${definition.name} intensity`} type="range" min="0" max="100" step="1" value={effect.strength} disabled={!effect.enabled} onChange={(event) => updateEffect(effect.id, { strength: Number(event.target.value) })}/>
              </section>;
            })}</div> : <div className="effects-empty applied-empty">No effects yet. Choose one above to add it to this asset.</div>}
            {selectedAsset.kind === 'image' && <button className="color-adjustment-reset" disabled={exportingImage} onClick={() => void startImageExport()}>{exportingImage ? 'Rendering PNG…' : 'Export edited image (PNG)'}</button>}
          </>}
        </div> : activeTool === 'text' || activeTool === 'captions' || activeTool === 'transitions' || activeTool === 'ai'
          ? <CreativeToolsPanel
            tool={activeTool}
            overlays={project.textOverlays}
            playhead={playhead}
            selectedClip={selectedClip}
            onAddOverlays={addTextOverlays}
            onUpdateOverlay={updateTextOverlay}
            onRemoveOverlay={removeTextOverlay}
            onSetPlayhead={(time) => { setPreviewMode('timeline'); setPlayhead(time); }}
            onTransitionChange={updateTransition}
            onTransitionStyleChange={updateTransitionStyle}
          />
          : activeTool === 'elements' ? <ElementsPanel elements={project.elements} selected={selectedElement} playhead={playhead}
            onAddShape={(kind: ShapeKind) => addElement({ shape: defaultShape(kind, project.canvas.width) })}
            onAddSticker={(emoji) => addElement({ sticker: { emoji, size: Math.round(project.canvas.width * 0.22) } })}
            onSelect={(id) => { selectElement(id); const element = project.elements.find((item) => item.id === id); if (element && (playhead < element.start || playhead >= element.start + element.duration)) setPlayhead(element.start); }}
            onUpdate={updateElement} onDuplicate={duplicateElement} onRemove={removeElement}/>
          : <div className="tool-empty"><span className="tool-empty-icon"><activeToolInfo.icon size={20}/></span><h2>{activeToolInfo.label} workspace</h2><p>Add media to your project to explore {activeToolInfo.label.toLowerCase()} tools.</p><button onClick={() => setActiveTool('media')}>Browse project media<ChevronDown size={13}/></button><div className="planned-note"><LockKeyhole size={13}/>More capabilities are on the roadmap</div></div>}
      </aside>

      <section className="editor-main">
        <div className="canvas-toolbar"><div className="canvas-select"><span className="canvas-dot"/><span>Canvas</span><span className="toolbar-muted">·</span><label className="canvas-preset-select"><select aria-label="Canvas aspect ratio" value={canvasPresetId(project.canvas.width, project.canvas.height)} onChange={(event) => updateCanvasPreset(event.target.value)}>{CANVAS_PRESETS.map((preset) => <option key={preset.id} value={preset.id}>{preset.label}</option>)}<option value="custom" disabled>Custom {project.canvas.width} × {project.canvas.height}</option></select><ChevronDown size={12}/></label><button className="mobile-import" onClick={() => fileRef.current?.click()}><Upload size={14}/>Import</button></div><div className="canvas-tools"><button className="tool-chip" aria-pressed={safeMarginsEnabled} onClick={toggleSafeMargins}><Frame size={14}/>Safe area</button><span className="toolbar-separator"/><button className="icon-button tiny" title="Zoom out" onClick={() => setCanvasZoom((value) => Math.max(0.25, Math.round(value / 1.25 * 100) / 100))}><ZoomOut size={15}/></button><button className="zoom-value" onClick={() => { setCanvasZoom(1); setCanvasPan({ x: 0, y: 0 }); }}>{Math.round(canvasZoom * 100)}%</button><button className="icon-button tiny" title="Zoom in" onClick={() => setCanvasZoom((value) => Math.min(4, Math.round(value * 1.25 * 100) / 100))}><ZoomIn size={15}/></button><button className="icon-button tiny" title="Fit to screen · Ctrl 0" onClick={() => { setCanvasZoom(1); setCanvasPan({ x: 0, y: 0 }); }}><Maximize2 size={14}/></button></div></div>
        <div className="preview-stage">
          <div className="stage-corner top-left"/><div className="stage-corner top-right"/><div className="stage-corner bottom-left"/><div className="stage-corner bottom-right"/>
          <div className="canvas-frame" style={{ aspectRatio: `${project.canvas.width} / ${project.canvas.height}`, transform: `translate(${canvasPan.x}px, ${canvasPan.y}px) scale(${canvasZoom})`, transition: imageTool === 'hand' ? 'none' : undefined }}>
            <div className="canvas-gradient" style={{ background: project.canvas.background }}>
              {activeTool === 'image' ? <div className="image-composition" ref={compositionRef} aria-label="Layered image composition" onPointerMove={moveImageLayerResize} onPointerUp={finishImageLayerResize} onPointerCancel={finishImageLayerResize}>{project.imageLayers.map((layer, index) => {
                if (!layer.visible) return null;
                // Layers with a style or adjustments get a group wrapper so the filter applies after the transform (matches export).
                const fx = hasLayerFx(layer);
                const wrap = (node: ReactNode) => fx ? <div key={layer.id} className="layer-fx-group" data-layer-fx={layer.id} style={{ zIndex: index, opacity: layer.opacity, mixBlendMode: layer.blendMode, filter: layerFilter(layer, compositionWidth / project.canvas.width) }}>{node}</div> : node;
                const groupReset = fx ? { opacity: 1, mixBlendMode: 'normal' as const, zIndex: undefined } : {};
                if (layer.shape || layer.text) {
                  const vectorStyle = { zIndex: index, opacity: layer.opacity, mixBlendMode: layer.blendMode, clipPath: `inset(${layer.cropTop * 100}% ${layer.cropRight * 100}% ${layer.cropBottom * 100}% ${layer.cropLeft * 100}%)`, maskImage: layer.mask === 'ellipse' ? 'radial-gradient(ellipse, #000 69%, transparent 70%)' : undefined, WebkitMaskImage: layer.mask === 'ellipse' ? 'radial-gradient(ellipse, #000 69%, transparent 70%)' : undefined, transform: `translate(${layer.x}%, ${layer.y}%) rotate(${layer.rotation}deg) scale(${layer.scale * (layer.flipX ? -1 : 1)}, ${layer.scale * (layer.flipY ? -1 : 1)})`, touchAction: 'none' } as const;
                  return wrap(<VectorLayerSvg key={layer.id} layer={layer} width={project.canvas.width} height={project.canvas.height} style={{ ...vectorStyle, ...groupReset }} onPointerDown={(event) => imageTool === 'move' && beginImageLayerDrag(event, layer)} onPointerMove={moveImageLayer} onPointerUp={finishImageLayerDrag}/>);
                }
                const asset = project.assets.find((item) => item.id === layer.assetId);
                const url = mediaUrls[layer.assetId];
                if (!asset || !url) return null;
                const style = effectStyle(project.effects, asset.id, project.colorAdjustments[asset.id]);
                const layerStyle = { zIndex: index, opacity: layer.opacity, mixBlendMode: layer.blendMode, filter: style.filter, clipPath: `inset(${layer.cropTop * 100}% ${layer.cropRight * 100}% ${layer.cropBottom * 100}% ${layer.cropLeft * 100}%)`, maskImage: layer.mask === 'ellipse' ? 'radial-gradient(ellipse, #000 69%, transparent 70%)' : undefined, WebkitMaskImage: layer.mask === 'ellipse' ? 'radial-gradient(ellipse, #000 69%, transparent 70%)' : undefined, transform: `translate(${layer.x}%, ${layer.y}%) rotate(${layer.rotation}deg) scale(${layer.scale * (layer.flipX ? -1 : 1)}, ${layer.scale * (layer.flipY ? -1 : 1)})`, touchAction: 'none' } as const;
                if ((imageTool === 'brush' || imageTool === 'eraser') && layer.id === selectedImageLayerId && !layer.locked) {
                  return wrap(<PaintLayerCanvas key={layer.id} layer={layer} url={url} frameWidth={project.canvas.width} frameHeight={project.canvas.height} tool={imageTool} brush={brush} layerStyle={{ ...layerStyle, ...groupReset }} selection={selection} onCommit={(blob) => void applyLayerPixels(layer.id, blob)} onError={setNotice}/>);
                }
                return wrap(<img key={layer.id} alt={layer.name} src={url} draggable={false} onPointerDown={(event) => imageTool === 'move' && beginImageLayerDrag(event, layer)} onPointerMove={moveImageLayer} onPointerUp={finishImageLayerDrag} onPointerCancel={finishImageLayerDrag} style={{ ...layerStyle, ...groupReset, cursor: layer.locked || imageTool !== 'move' ? 'default' : 'grab' }} />);
              })}{selection && <SelectionOutline mask={selection}/>}{imageTool !== 'move' && imageTool !== 'brush' && imageTool !== 'eraser' && <ImageToolSurface tool={imageTool} frameWidth={project.canvas.width} frameHeight={project.canvas.height} onSelect={selectShape} onPoint={handleSurfacePoint} onGradient={(from, to) => void editLayerPixels((canvas, mask, toImage) => drawGradient(canvas, toImage(from), toImage(to), brush.color, backgroundColor, gradientKind, mask, brush.opacity), 'Gradient')} onPan={(dx, dy) => setCanvasPan((pan) => ({ x: pan.x + dx, y: pan.y + dy }))}/>}{imageTool === 'move' && selectedImageLayer && selectedImageLayer.visible && !selectedImageLayer.locked && <div className="image-transform-box" role="group" aria-label={`Resize ${selectedImageLayer.name}`} style={{ transform: `translate(${selectedImageLayer.x}%, ${selectedImageLayer.y}%) rotate(${selectedImageLayer.rotation}deg) scale(${selectedImageLayer.scale})` }}><button type="button" className="image-transform-handle nw" aria-label="Resize layer from top left" onPointerDown={(event) => beginImageLayerResize(event, selectedImageLayer)}/><button type="button" className="image-transform-handle ne" aria-label="Resize layer from top right" onPointerDown={(event) => beginImageLayerResize(event, selectedImageLayer)}/><button type="button" className="image-transform-handle sw" aria-label="Resize layer from bottom left" onPointerDown={(event) => beginImageLayerResize(event, selectedImageLayer)}/><button type="button" className="image-transform-handle se" aria-label="Resize layer from bottom right" onPointerDown={(event) => beginImageLayerResize(event, selectedImageLayer)}/></div>}</div> : previewMode === 'timeline' ? <TimelineComposition items={activeTimelineItems} mediaUrls={mediaUrls} effects={project.effects} colorAdjustments={project.colorAdjustments} overlays={project.textOverlays} playhead={playhead} selectedOverlayId={selectedTextOverlayId} onSelectOverlay={setSelectedTextOverlayId} onMediaElement={setTimelineMediaElement} onMediaMetadata={updateClipDuration} canvasWidth={project.canvas.width} canvasHeight={project.canvas.height} activeElements={project.elements.filter((element) => playhead >= element.start && playhead < element.start + element.duration).length}><ElementsLayer elements={project.elements} time={playhead} width={project.canvas.width} height={project.canvas.height} selectedId={selectedElementId} playing={playing} onSelect={selectElement} onLiveStart={beginLiveEdit} onLiveChange={liveUpdateElement} onLiveEnd={endLiveEdit}/></TimelineComposition> : selectedAsset && mediaUrls[selectedAsset.id] ? <div className="media-preview">
                {selectedAsset.kind === 'video' ? <video src={mediaUrls[selectedAsset.id]} style={{ filter: previewEffect.filter }} playsInline controls/> : selectedAsset.kind === 'image' ? <img src={mediaUrls[selectedAsset.id]} alt={selectedAsset.name} style={{ filter: previewEffect.filter }}/> : <div className="audio-preview"><div className="audio-preview-icon"><AudioLines size={25}/></div><strong>{selectedAsset.name}</strong><span>Audio preview</span><audio src={mediaUrls[selectedAsset.id]} controls/></div>}
                {selectedAsset.kind !== 'audio' && previewEffect.vignette > 0 && <div className="preview-vignette" style={{ background: `radial-gradient(ellipse at center, transparent 38%, rgba(0,0,0,${previewEffect.vignette * 0.78}) 100%)` }}/>}
              </div> : <><div className="canvas-glow one"/><div className="canvas-glow two"/><div className="canvas-center"><div className="center-mark"><Clapperboard size={21}/></div><span className="canvas-overline">{selectedAsset ? 'MEDIA PREVIEW' : 'YOUR NEXT STORY'}</span><strong>{selectedAsset ? selectedAsset.name : <>Make room<br/>for the <em>moment.</em></>}</strong><span className="canvas-caption">{selectedAsset ? loadingAssetId === selectedAsset.id ? 'Restoring media…' : 'Media preview is unavailable on this device.' : 'A new canvas is a blank invitation.'}</span></div></>}
              {safeMarginsEnabled && <div className="canvas-safe"><span>SAFE AREA</span></div>}
            </div>
          </div>
          <div className="preview-hint"><span className="hint-pulse"/>PREVIEW <span className="hint-divider"/> {project.canvas.width} × {project.canvas.height}</div>
          <button className="fullscreen-button" title="Fullscreen preview" onClick={(event) => { const frame = event.currentTarget.parentElement?.querySelector('.canvas-frame'); if (frame?.requestFullscreen) void frame.requestFullscreen(); }}><Maximize2 size={14}/></button>
        </div>
        <div className="transport"><div className="transport-left"><button className="icon-button" title="Go to start" aria-label="Go to start" onClick={() => { setPlaying(false); setPreviewMode('timeline'); setPlayhead(0); }}><span className="skip-start">|◀</span></button><button className="play-button" title="Play / pause · Space" aria-label="Play / pause · Space" onClick={togglePlayback}>{playing ? <Pause size={16} fill="currentColor"/> : <Play size={16} fill="currentColor"/>}</button><button className="icon-button" title="Step forward" aria-label="Step forward" onClick={() => { setPlaying(false); setPreviewMode('timeline'); setPlayhead((time) => Math.min(sequenceDuration, time + 1 / project.canvas.fps)); }}><span className="skip-next">▶|</span></button><span className="transport-time"><strong>{formatTime(playhead)}</strong><span> / {formatTime(sequenceDuration || duration)}</span></span></div><div className="transport-right"><button className="icon-button" title={previewMuted ? 'Unmute preview' : 'Mute preview'} aria-label={previewMuted ? 'Unmute preview' : 'Mute preview'} aria-pressed={previewMuted} onClick={() => setPreviewMuted((muted) => !muted)}><Volume2 size={15} opacity={previewMuted ? .45 : 1}/></button><span className="toolbar-separator"/><button className="icon-button" title="Playback quality"><Gauge size={15}/></button><button className="quality-label">Full quality <ChevronDown size={12}/></button></div></div>
        <section className="timeline">
          <div className="timeline-header"><div className="timeline-title"><span className="eyebrow">SEQUENCE</span><strong>Timeline</strong><span className="timeline-pill">{project.tracks.length} tracks</span></div><div className="timeline-actions">{selectedClip && <><button className="tool-chip" onClick={splitSelectedClip}><Scissors size={14}/>Split</button><button className="icon-button tiny" title="Duplicate clip · Ctrl D" onClick={duplicateSelectedClip}><Copy size={14}/></button><button className="icon-button tiny" title="Delete clip · Delete" onClick={deleteSelectedClip}><Trash2 size={14}/></button><button className="tool-chip" title="Delete clip and close the gap · Shift Delete" onClick={rippleDeleteSelectedClip}>Ripple delete</button></>}<button className={`tool-chip ${timelineSnapEnabled ? 'selected' : ''}`} aria-pressed={timelineSnapEnabled} title="Snap clips to nearby clip edges and playhead" onClick={() => setTimelineSnapEnabled((enabled) => !enabled)}><Magnet size={14}/>Snap</button><button className="icon-button tiny" title="Timeline settings"><Settings2 size={15}/></button><span className="toolbar-separator"/><button className="icon-button tiny" onClick={() => setTimelineZoom((value) => Math.max(0.5, Math.round((value / 1.25) * 100) / 100))} title="Zoom out timeline"><ZoomOut size={15}/></button><button className="icon-button tiny" onClick={() => setTimelineZoom((value) => Math.min(8, Math.round((value * 1.25) * 100) / 100))} title="Zoom in timeline"><ZoomIn size={15}/></button></div></div>
          <div className="track-type-actions" aria-label="Add track">
            <button onClick={() => addTrack('video')}><Film size={13}/>Add video track</button>
            <button onClick={() => addTrack('audio')}><Music2 size={13}/>Add audio track</button>
            <button aria-expanded={trackManagerOpen} onClick={() => setTrackManagerOpen((open) => !open)}><Settings2 size={13}/>{trackManagerOpen ? 'Close track manager' : 'Manage tracks'}</button>
          </div>
          {trackManagerOpen && <div className="track-management-panel" aria-label="Track management">
            {project.tracks.map((track, index) => <form className="track-management-row" key={track.id} onSubmit={(event) => { event.preventDefault(); renameTrack(track.id, trackNames[track.id] ?? track.name); }}>
              <span className="track-color" style={{ background: track.color }}/>
              <input aria-label={`Track name ${track.name}`} value={trackNames[track.id] ?? track.name} maxLength={80} onChange={(event) => { const name = event.currentTarget.value; setTrackNames((previous) => ({ ...previous, [track.id]: name })); }}/>
              <button type="submit" aria-label={`Save track name ${track.name}`} title="Save track name"><Pencil size={12}/></button>
              <button type="button" aria-label={`Move ${track.name} up`} title="Move track up" disabled={index === 0} onClick={() => moveTrack(track.id, -1)}><ArrowUp size={12}/></button>
              <button type="button" aria-label={`Move ${track.name} down`} title="Move track down" disabled={index === project.tracks.length - 1} onClick={() => moveTrack(track.id, 1)}><ArrowDown size={12}/></button>
              <button type="button" className="track-delete" aria-label={`Delete ${track.name}`} title="Delete track" onClick={() => deleteTrack(track.id)}><Trash2 size={12}/></button>
            </form>)}
          </div>}
          <div className="timeline-body"><div className="track-labels"><div className="ruler-spacer"><button title="Add track" onClick={() => addTrack('video')}><Plus size={15}/></button></div>{project.tracks.map((track, index) => <div className="track-label" key={track.id}><span className="track-color" style={{ background: track.color }}/><span className="track-name">{track.name}</span><button title={track.kind === 'audio' ? 'Mute track' : 'Hide track'} onClick={() => commit({ ...project, tracks: project.tracks.map((item, i) => i === index ? { ...item, [item.kind === 'audio' ? 'muted' : 'hidden']: !item[item.kind === 'audio' ? 'muted' : 'hidden'] } : item) })}>{track.kind === 'audio' ? <Volume2 size={13} opacity={track.muted ? .4 : 1}/> : <Square size={12} opacity={track.hidden ? .4 : 1}/>}</button><button title="Lock track" onClick={() => commit({ ...project, tracks: project.tracks.map((item, i) => i === index ? { ...item, locked: !item.locked } : item) })}><LockKeyhole size={12} opacity={track.locked ? 1 : .5}/></button></div>)}</div>
            <div className="timeline-scroll"><div className="timeline-content" style={{ width: `${100 * timelineZoom}%`, minWidth: `${450 * timelineZoom}px` }} onClick={(event) => { const bounds = event.currentTarget.getBoundingClientRect(); setPreviewMode('timeline'); setPlayhead(Math.max(0, Math.min(duration, (event.clientX - bounds.left) / bounds.width * duration))); }}><div className="ruler">{rulerMarks.map((mark) => <div key={mark} className="ruler-mark" style={{ left: `${mark / duration * 100}%` }}><i/><span>{formatTime(mark)}</span></div>)}</div>{project.tracks.map((track) => <div className="track-lane" data-track-id={track.id} key={track.id}><div className="lane-grid"/>{track.id === graphicsTrackId && graphicItems.placed.map((item) => <div key={item.id} role="button" tabIndex={0} aria-label={`${item.type === 'element' ? 'Element' : item.tone === 'caption' ? 'Caption' : 'Title'} ${item.label}`} className={`graphic-block ${item.tone} ${item.selected ? 'selected' : ''}`} style={{ left: `${item.start / duration * 100}%`, width: `${Math.max(0.6, item.duration / duration * 100)}%`, top: `${item.row / graphicItems.rows * 100}%`, height: `${100 / graphicItems.rows}%` }} onClick={(event) => event.stopPropagation()} onPointerDown={(event) => beginGraphicDrag(event, item.type, item.id, item.start, item.duration)} onPointerMove={moveGraphicDrag} onPointerUp={endGraphicDrag} onPointerCancel={endGraphicDrag}><span className="graphic-trim" data-graphic-trim="start"/><span className="graphic-label">{item.label}</span><span className="graphic-trim end" data-graphic-trim="end"/></div>)}{project.clips.filter((clip) => clip.trackId === track.id).map((clip) => { const asset = project.assets.find((item) => item.id === clip.assetId); if (!asset) return null; return <button className={`clip ${clip.id === selectedClipId ? 'clip-selected' : ''}`} key={clip.id} disabled={track.locked} style={{ left: `${clip.start / duration * 100}%`, width: `${Math.max(8, clip.duration / duration * 100)}%`, borderColor: `${track.color}77`, background: `linear-gradient(100deg, ${track.color}38, ${track.color}20)` }} onPointerDown={(event) => startTimelineDrag(event, clip)} onClick={(event) => { event.stopPropagation(); setPlaying(false); setPreviewMode('timeline'); setSelectedClipId(clip.id); setSelectedAssetId(asset.id); setPlayhead(clip.start); setNotice(`${asset.name} selected.`); }}><span className="clip-trim-handle" data-trim-handle="start" role="slider" aria-label={`Trim start of ${asset.name}`} aria-valuemin={0} aria-valuenow={clip.start}/><span className="clip-grip"/><span className="clip-icon">{asset.kind === 'audio' ? <AudioLines size={13}/> : <Film size={13}/>}</span><span className="clip-name">{asset.name}</span>{track.kind === 'audio' && asset.kind === 'audio' && <TimelineClipWaveform waveform={audioWaveforms[asset.id]} clip={clip} assetName={asset.name}/>}<span className="clip-grip end"/><span className="clip-trim-handle end" data-trim-handle="end" role="slider" aria-label={`Trim end of ${asset.name}`} aria-valuemin={0} aria-valuenow={clip.duration}/></button>; })}</div>)}<div className="playhead" style={{ left: `${playhead / duration * 100}%` }}><i/></div></div><button className="timeline-add-track" onClick={() => addTrack('video')}><Plus size={14}/></button></div></div>
            <div className="timeline-footer"><span><Command size={12}/> Click timeline to move playhead</span><span>Snapping <i className="toggle-on"/></span><button onClick={saveDraft}><Cloud size={13}/>Save draft</button></div>
          </section>
      </section>
      <aside className="inspector">
        <div className="inspector-head"><span className="eyebrow">PROPERTIES</span><button className="icon-button subtle" aria-label="Inspector options"><MoreHorizontal size={17}/></button></div>
        <div className="inspector-content">
          <div className="selection-card"><div className="selection-icon"><Frame size={17}/></div><div><strong>Canvas settings</strong><span>{project.canvas.width} × {project.canvas.height}</span></div><ChevronDown size={14}/></div>
          <section className="inspector-section">
            <div className="section-title"><span>FORMAT</span></div>
            <div className="format-preview">
              <div className="format-portrait" style={{ aspectRatio: `${project.canvas.width} / ${project.canvas.height}` }}><span/></div>
              <div className="format-copy"><strong>{CANVAS_PRESETS.find((preset) => preset.id === canvasPresetId(project.canvas.width, project.canvas.height))?.label ?? 'Custom canvas'}</strong><span>Canvas dimensions</span></div>
            </div>
            <label className="canvas-property-label">Preset
              <select aria-label="Inspector canvas preset" value={canvasPresetId(project.canvas.width, project.canvas.height)} onChange={(event) => updateCanvasPreset(event.target.value)}>
                {CANVAS_PRESETS.map((preset) => <option key={preset.id} value={preset.id}>{preset.label}</option>)}
                <option value="custom" disabled>Custom {project.canvas.width} × {project.canvas.height}</option>
              </select>
            </label>
            <div className="dimension-row">
              <label>Width<div><input aria-label="Canvas width" type="number" min="1" max={MAX_CANVAS_DIMENSION} step="1" value={project.canvas.width} onChange={(event) => updateCanvasDimension('width', event.currentTarget.valueAsNumber)}/><span>px</span></div></label>
              <span className="dimension-link">×</span>
              <label>Height<div><input aria-label="Canvas height" type="number" min="1" max={MAX_CANVAS_DIMENSION} step="1" value={project.canvas.height} onChange={(event) => updateCanvasDimension('height', event.currentTarget.valueAsNumber)}/><span>px</span></div></label>
            </div>
            <label className="canvas-property-label">Frame rate
              <select aria-label="Frame rate" value={FRAME_RATE_PRESETS.includes(project.canvas.fps as typeof FRAME_RATE_PRESETS[number]) ? String(project.canvas.fps) : 'custom'} onChange={(event) => updateFrameRate(Number(event.target.value))}>
                {FRAME_RATE_PRESETS.map((fps) => <option key={fps} value={fps}>{fps} fps</option>)}
                {!FRAME_RATE_PRESETS.includes(project.canvas.fps as typeof FRAME_RATE_PRESETS[number]) && <option value="custom" disabled>{project.canvas.fps} fps custom</option>}
              </select>
            </label>
          </section>
          <section className="inspector-section"><div className="section-title"><span>CANVAS</span></div><div className="inspector-property"><span>Background</span><label className="color-picker"><input aria-label="Canvas background color" type="color" value={project.canvas.background} style={{ width: 18, height: 18, padding: 0, border: 0, borderRadius: 3, background: 'transparent', cursor: 'pointer' }} onChange={(event) => commit({ ...project, canvas: { ...project.canvas, background: event.currentTarget.value } })}/><span>{project.canvas.background}</span></label></div><div className="inspector-property"><span>Safe margins</span><button className={`switch${safeMarginsEnabled ? ' on' : ''}`} aria-label="Safe margins" aria-pressed={safeMarginsEnabled} onClick={toggleSafeMargins}><i/></button></div></section>
          <section className="inspector-section layer-summary"><div className="section-title"><span>LAYERS</span><button className="icon-button subtle"><Plus size={15}/></button></div>{project.tracks.map((track) => <div className="layer-row" key={track.id}><span className="track-color" style={{ background: track.color }}/><span>{track.name}</span><button title="Lock layer"><LockKeyhole size={12}/></button></div>)}</section>
          <div className="inspector-tip"><Sparkles size={14}/><span>Select a layer or clip to see its editing controls here.</span></div>
        </div>
        <div className="inspector-bottom"><button><CircleHelp size={14}/>Inspector guide</button><span>⌘ /</span></div>
      </aside>
    </section>
    <footer className="statusbar"><div><span className="status-online"/>Workspace ready</div><span>Frameforge Studio <i>·</i> Draft 1.0</span><button onClick={() => setNotice('Shortcuts: Space play/pause · S split · Delete remove · Shift+Delete ripple delete · Ctrl+D duplicate · Ctrl+Z / Ctrl+Shift+Z undo/redo · Ctrl+S save · Image Studio: V move, B brush, E eraser, [ ] brush size, arrows nudge')}><CircleHelp size={13}/>Shortcuts</button></footer>
    {exportOpen && <div className="export-backdrop" role="presentation" onMouseDown={(event) => { if (!exporting && event.target === event.currentTarget) setExportOpen(false); }}>
      <section className="export-modal" role="dialog" aria-modal="true" aria-labelledby="export-title">
        <button className="modal-close" aria-label="Close export" disabled={exporting} onClick={() => setExportOpen(false)}>×</button>
        <div className="modal-mark"><Download size={18}/></div><span className="eyebrow">LOCAL EXPORT</span><h2 id="export-title">Export your project</h2>
        <p className="modal-description">Render the timeline to a video file in your browser, or download the editable project document.</p>
        <div className="export-options">
          <label>Format<select aria-label="Video format" value={videoFormat} disabled={exporting} onChange={(event) => setVideoFormat(event.target.value as VideoExportFormat)}>
            <option value="mp4" disabled={!videoFormats.includes('mp4')}>MP4 (H.264){videoFormats.includes('mp4') ? '' : ' · not supported by this browser'}</option>
            <option value="webm" disabled={!videoFormats.includes('webm')}>WebM (VP9/VP8)</option>
          </select></label>
          <label>Quality<select aria-label="Video quality" value={videoQuality} disabled={exporting} onChange={(event) => setVideoQuality(event.target.value as typeof videoQuality)}>
            <option value="standard">Standard · smaller file</option><option value="high">High</option><option value="max">Maximum</option>
          </select></label>
          <span>{project.canvas.width} × {project.canvas.height} · {project.canvas.fps} fps</span>
        </div>
        <button className="modal-submit" onClick={() => void startVideoExport()} disabled={exporting}>{exporting ? `Rendering video · ${Math.round(exportProgress * 100)}%` : `Render video (.${videoFormat})`}</button>
        <button className="modal-secondary" onClick={downloadProjectFile} disabled={exporting}>Download editable project (.frameforge.json)</button>
        {exporting && <div className="export-progress" aria-label="Export progress"><div><i style={{ width: `${Math.round(exportProgress * 100)}%` }}/></div><span>{Math.round(exportProgress * 100)}%</span><button className="modal-secondary" onClick={() => exportAbort.current?.abort()}>Cancel render</button></div>}
        {exportError && <p className="export-error" role="alert">{exportError}</p>}
        <p className="export-note">Rendering runs in real time (a 30-second edit takes about 30 seconds) and includes timeline video, images, audio, text with animations, transitions, and effects. Keep this tab visible while rendering.</p>
      </section>
    </div>}
    {accountOpen && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) { setAccountOpen(false); setOrganizationRequestOpen(false); setSupportTicketOpen(false); } }}><section className={`account-modal ${organizationRequestOpen || supportTicketOpen ? 'account-modal-request' : ''}`} role="dialog" aria-modal="true" aria-labelledby="account-title"><button className="modal-close" aria-label="Close" onClick={() => { setAccountOpen(false); setOrganizationRequestOpen(false); setSupportTicketOpen(false); }}>×</button><div className="modal-mark"><Clapperboard size={18}/></div><span className="eyebrow">FRAMEFORGE ACCOUNT</span><h2 id="account-title">{organizationRequestOpen ? 'Organisation request' : supportTicketOpen ? 'Contact support' : currentUser ? 'Your workspace' : authMode === 'login' ? 'Welcome back' : 'Create your account'}</h2>{currentUser ? organizationRequestOpen ? <OrganizationRequestForm/> : supportTicketOpen ? <SupportTicketForm/> : <><p className="modal-description">Signed in as <strong>{currentUser.email}</strong>. Your project can sync to your account.</p><button className="modal-submit" onClick={saveDraft}>Sync this project</button><button className="modal-secondary" onClick={() => setOrganizationRequestOpen(true)}>Request an organisation</button><button className="modal-secondary" onClick={() => setSupportTicketOpen(true)}>Contact support</button><button className="modal-secondary" onClick={signOut}>Sign out</button></> : <form onSubmit={submitAuth}><p className="modal-description">Sign in to sync your project. Your local draft stays on this device.</p><label>Email address<input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com"/></label><label>Password<input type="password" autoComplete={authMode === 'login' ? 'current-password' : 'new-password'} required minLength={10} maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="At least 10 characters"/></label>{authError && <p className="auth-error" role="alert">{authError}</p>}<button className="modal-submit" disabled={authBusy}>{authBusy ? 'Connecting…' : authMode === 'login' ? 'Sign in and sync' : 'Create account'}</button><button type="button" className="modal-secondary" onClick={() => { setAuthError(''); setAuthMode(authMode === 'login' ? 'register' : 'login'); }}>{authMode === 'login' ? 'New to Frameforge? Create account' : 'Already have an account? Sign in'}</button></form>}</section></div>}
    {cloudConflict && <div className="modal-backdrop"><section className="account-modal cloud-conflict-modal" role="dialog" aria-modal="true" aria-labelledby="cloud-conflict-title"><div className="modal-mark"><Cloud size={18}/></div><span className="eyebrow">PROJECT SYNC</span><h2 id="cloud-conflict-title">This project changed elsewhere</h2><p className="modal-description" role="alert">{cloudConflict}</p><p className="modal-description">Your current work remains saved as a local draft. Reload the account copy, or replace it after a backup is saved to version history.</p><button className="modal-submit" disabled={resolvingCloudConflict || !cloudProjectId} onClick={() => void reloadCloudConflict()}>{resolvingCloudConflict ? 'Loading…' : 'Reload account version'}</button><button className="modal-secondary" disabled={resolvingCloudConflict || !cloudProjectId} onClick={() => void keepLocalCloudConflict()}>Keep this device version</button><button className="modal-secondary" disabled={resolvingCloudConflict} onClick={keepLocalOnlyAfterConflict}>Keep as local draft only</button></section></div>}
    {notice && <div className="toast" role="status"><span>{notice}</span><button onClick={() => setNotice('')}>Dismiss</button></div>}
  </main>;
}
