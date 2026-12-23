// Conspiracy Board UI. Motif: pinned Polaroids on toasted cork connected by labelled crimson string,
// red-marker circles/arrows over evidence, and tilted crimson Operation Stamps.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import {
  Camera,
  Check,
  Lock,
  Plus,
  Shuffle,
  Spline,
  Trophy,
  Upload,
} from 'lucide-preact';
import {
  DoneWall,
  KeepsakeButton,
  LookUp,
  PlayerChip,
  PointsNote,
  RoundDots,
  RulesSheet,
  Timer,
  playerOf,
  u,
  useAssets,
  useDraft,
  useServerNow,
  useSfxCount,
  useSfxCue,
  type Stroke,
} from '../../client/kit';
import type { AssetMap, ClientGameModule, PlayerProps, ScreenProps } from '../../client/gameModule';
import type { HowSteps } from '../../client/kit';
import { hostPlayer, hostScreen } from '../../client/cast/withHost';
import { moment, useHost } from './cast';
import type { Lobby } from '../../shared/types';
import {
  CaseBoardStage,
  ConnectBoardEditor,
  EvidenceMedia,
  EvidencePhoto,
  ZoomMarkBoard,
  type LiveClue,
} from './board';
import type {
  CaseBoardView,
  CastMember,
  CbAction,
  CbView,
  EvidenceRef,
  PlacedClue,
} from './logic';
import { boardKeepsake } from './exportBoard';
import { compressEvidencePhoto } from './photo';
import {
  CASE_VOTE_MS,
  DEFAULT_CLUE_SPOTS,
  FINALE_MS,
  GRAND_PICK_MS,
  GRAND_VOTE_MS,
  MAX_LABEL_CHARS,
  MAX_STORY_CHARS,
  SHOW_STORY_AT_MS,
  SUSPECT_NODE,
  type BoardEdge,
  isConnectedToSuspect,
  normalizeEdge,
  showMarksAtMs,
} from './rules';
import { play } from './sfx';
import './ui.css';

// ---------- Shared helpers ----------

function useCbCues(view: CbView) {
  useSfxCount(view.done.length);
  useSfxCue(`${view.phase}:${view.sub ?? ''}`, (key) => {
    if (key === 'case-vote:show' || key === 'grand-vote:show') play('string');
    else if (key === 'case-vote:tally') play('stamp');
    else if (key === 'finale:') play('caseClosed');
  });
}

function assetIds(view: CbView): string[] {
  const ids = new Set<string>();
  const addRef = (r: EvidenceRef | null | undefined) => {
    if (r?.kind === 'upload') ids.add(r.assetId);
  };
  addRef(view.you?.clue);
  const addTask = (t: { lead: { photo: EvidenceRef }; hand: Array<{ photo: EvidenceRef }>; markAsset?: string | null } | null | undefined) => {
    if (!t) return;
    addRef(t.lead.photo);
    t.hand.forEach((h) => addRef(h.photo));
    if (t.markAsset) ids.add(t.markAsset);
  };
  addTask(view.you?.connectTask);
  addTask(view.you?.writeTask);
  addTask(view.you?.markTask);
  view.cast.forEach((m) => addRef(m.photo));
  addRef(view.you?.pick?.photo);

  const addBoard = (c: CaseBoardView) => {
    addRef(c.lead.photo);
    c.hand.forEach((h) => addRef(h.photo));
    if (c.markAsset) ids.add(c.markAsset);
  };
  view.caseVote?.cases.forEach(addBoard);
  view.topCases.forEach(addBoard);
  view.grand?.theories?.forEach((t) => addRef(t.photo));
  return [...ids];
}

function Done({ view, lobby, size }: { view: CbView; lobby: Lobby; size: string }) {
  const ids = view.players.filter((p) => !view.gone.includes(p));
  return <DoneWall lobby={lobby} ids={ids} done={view.done} size={size} named={ids.length <= 8} />;
}

function DoneMark() {
  return (
    <span class="cb-sent" role="img" aria-label="Locked in">
      <Check strokeWidth={3.5} aria-hidden="true" />
    </span>
  );
}

function phaseTotalMs(view: CbView): number {
  if (view.phase === 'drop-person' || view.phase === 'drop-item') return view.dropMs;
  if (view.phase === 'connect') return view.connectMs;
  if (view.phase === 'write' || view.phase === 'grand-write') return view.writeMs;
  if (view.phase === 'mark') return view.markMs;
  if (view.phase === 'grand-pick') return GRAND_PICK_MS;
  if (view.phase === 'case-vote') return CASE_VOTE_MS;
  if (view.phase === 'grand-vote') return GRAND_VOTE_MS;
  return FINALE_MS;
}

function TopCaseStrip({ topCases }: { topCases: CaseBoardView[] }) {
  if (topCases.length === 0) return null;
  return (
    <div class="cb-top-strip" aria-label="Top 3 Conspiracies">
      {topCases.map((c, idx) => (
        <div key={c.id} class="cb-top-pill">
          <span class="cb-top-rank">#{idx + 1}</span>
          <span class="cb-top-text">{c.story}</span>
        </div>
      ))}
    </div>
  );
}

/** Where a showcase is: which slot, and how far into it. idx is -1 during the short lead-in. */
function useShowClock(revealAt: number | null, stepMs: number, count: number): { idx: number; t: number } {
  const now = useServerNow(100);
  if (revealAt === null || count <= 0) return { idx: 0, t: 0 };
  const elapsed = now - revealAt;
  if (elapsed < 0) return { idx: -1, t: 0 };
  const idx = Math.min(count - 1, Math.floor(elapsed / stepMs));
  return { idx, t: elapsed - idx * stepMs };
}

const prefersReducedMotion = (): boolean =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * One showcase slot: the board first, the story at 1.2 s, then the red marks (the punchline) a little
 * past halfway, with the stamp sound. `sound` is true on the one device that shows it.
 */
function useShowBeats(clock: { idx: number; t: number }, stepMs: number, sound: boolean): { storyOn: boolean; marksOn: boolean } {
  const storyOn = clock.idx >= 0 && clock.t >= SHOW_STORY_AT_MS;
  const marksOn = clock.idx >= 0 && clock.t >= showMarksAtMs(stepMs);
  useSfxCue(marksOn ? clock.idx : -1, (i) => i >= 0 && sound && play('stamp'));
  return { storyOn, marksOn };
}

// ---------- Phone steps ----------

function ClueDropStep({
  view,
  send,
  assets,
  lobby,
  step,
}: {
  view: CbView;
  send(a: CbAction): void;
  assets: AssetMap;
  lobby: Lobby;
  step: 'person' | 'item';
}) {
  const clue = view.you?.clue ?? null;
  const locked = !!view.you?.locked;
  const [label, setLabel] = useState('');
  const [touchedLabel, setTouchedLabel] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setLabel('');
    setTouchedLabel(false);
    setError(null);
  }, [step]);

  useEffect(() => {
    if (!touchedLabel && view.you?.suggestedLabel) {
      setLabel(view.you.suggestedLabel);
    }
  }, [view.you?.suggestedLabel, touchedLabel]);

  // A typed but unlocked name survives the timer (it becomes the card's label).
  useDraft(label.trim(), (t) => send({ type: 'draft', round: 0, phase: step === 'person' ? 'drop-person' : 'drop-item', text: t }), {
    deadline: view.deadline,
    enabled: !locked,
  });

  const handleFile = async (file: File | undefined) => {
    if (!file || locked) return;
    setError(null);
    setBusy(true);
    try {
      const dataUrl = await compressEvidencePhoto(file);
      play('shutter');
      if (!touchedLabel) setLabel('');
      send({ type: 'upload', round: 0, step, dataUrl });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not use that photo.');
    } finally {
      setBusy(false);
    }
  };

  const instruct =
    step === 'person'
      ? 'Snap a suspect in this room, then name them.'
      : 'Snap a clue lying around this room, then title it.';

  const placeholder = step === 'person' ? 'Suspect name…' : 'Clue title…';
  const lockLabel = step === 'person' ? 'Lock In Suspect' : 'Lock In Clue';

  return (
    <section class="cb-page cb-drop">
      <div class="cb-head">
        <span class="eyebrow">{step === 'person' ? 'Step 1 · Suspect' : 'Step 2 · Clue'}</span>
        <Timer deadline={view.deadline} total={view.dropMs} />
      </div>
      <p class="cb-instruct">{instruct}</p>
      {error && <p class="cb-err">{error}</p>}
      <div class="cb-single-slot">
        {clue ? (
          <EvidenceMedia
            evidence={clue}
            assets={assets}
            caption={label.trim() || undefined}
            pin={step === 'item' ? 'tape' : 'pin'}
            tilt={-1.5}
          />
        ) : (
          <div class="cb-slot-empty">
            <span>{busy ? 'Shrinking…' : step === 'person' ? 'Suspect Photo' : 'Clue Photo'}</span>
          </div>
        )}
        {!locked && (
          <div class="cb-slot-actions">
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              class="cb-file-input"
              aria-label="Upload photo"
              onChange={(e) => {
                const inp = e.currentTarget as HTMLInputElement;
                void handleFile(inp.files?.[0]);
                inp.value = '';
              }}
            />
            <button
              type="button"
              class="btn btn-s cb-slot-btn"
              aria-label="Upload photo"
              disabled={busy}
              onClick={() => fileRef.current?.click()}
            >
              <Upload aria-hidden="true" size={18} />
              <span>Upload</span>
            </button>
            <button
              type="button"
              class="btn btn-s cb-slot-btn"
              aria-label="Shuffle random card"
              disabled={busy}
              onClick={() => {
                play('pin');
                setTouchedLabel(false);
                send({ type: 'house', round: 0, step });
              }}
            >
              <Shuffle aria-hidden="true" size={18} />
              <span>Shuffle</span>
            </button>
          </div>
        )}
      </div>
      {!locked && (
        <input
          type="text"
          class="input cb-label-input"
          maxLength={MAX_LABEL_CHARS}
          placeholder={placeholder}
          aria-label={placeholder}
          value={label}
          onInput={(e) => {
            setTouchedLabel(true);
            setLabel((e.target as HTMLInputElement).value);
          }}
        />
      )}
      <div class="cb-dock">
        {locked ? (
          <>
            <DoneMark />
            {!lobby.screenConnected && <Done view={view} lobby={lobby} size="32px" />}
          </>
        ) : (
          <button
            type="button"
            class="btn btn-primary btn-block"
            disabled={!clue || busy}
            onClick={() => {
              play('pin');
              send({ type: 'lockClue', round: 0, step, label: label.trim() });
            }}
          >
            <Lock aria-hidden="true" size={20} />
            <span>{lockLabel}</span>
          </button>
        )}
      </div>
    </section>
  );
}

function toPlacedClues(live: LiveClue[]): PlacedClue[] {
  return live.map(({ idx, x, y, s, r }) => ({
    idx,
    x: Math.round(x),
    y: Math.round(y),
    s: Math.round(s * 100) / 100,
    r: Math.round(r),
  }));
}

function ConnectStep({ view, send, assets, lobby }: { view: CbView; send(a: CbAction): void; assets: AssetMap; lobby: Lobby }) {
  const task = view.you?.connectTask;
  const sent = !!view.you?.submitted;
  const [placed, setPlaced] = useState<LiveClue[]>([]);
  const [edges, setEdges] = useState<BoardEdge[]>([]);
  const nextZ = useRef(1);

  const cleanPlaced = toPlacedClues(placed);
  const allLinked = placed.length > 0 && isConnectedToSuspect(placed.map((p) => p.idx), edges);

  useDraft(
    { placed: cleanPlaced, edges },
    (d) => d.placed.length > 0 && send({ type: 'draft', round: 1, phase: 'connect', placed: d.placed, edges: d.edges }),
    {
      deadline: view.deadline,
      enabled: !sent && cleanPlaced.length > 0,
    },
  );

  const addFromTray = (idx: number) => {
    if (sent || placed.some((p) => p.idx === idx)) return;
    const spot = DEFAULT_CLUE_SPOTS[placed.length % DEFAULT_CLUE_SPOTS.length];
    play('pin');
    setPlaced([...placed, { idx, x: spot.x, y: spot.y, s: spot.s, r: spot.r, z: ++nextZ.current }]);
    setEdges([...edges, normalizeEdge(SUSPECT_NODE, idx)]);
  };

  return (
    <section class="cb-page cb-connect-page">
      <div class="cb-head">
        <RoundDots round={1} rounds={2} noun="Round" />
        <Timer deadline={view.deadline} total={view.connectMs} />
      </div>
      <p class="cb-instruct">Tie a red string from {task?.lead.label ?? 'the suspect'} to every clue.</p>
      {task && (
        <ConnectBoardEditor
          lead={task.lead}
          hand={task.hand}
          placed={placed}
          edges={edges}
          onChange={(nextPlaced, nextEdges) => {
            setPlaced(nextPlaced);
            setEdges(nextEdges);
          }}
          assets={assets}
          disabled={sent}
        />
      )}
      {!sent && task && (
        <div class="cb-tray" role="group" aria-label="Available suspect and clues">
          {task.hand.map((card, idx) => {
            const used = placed.some((p) => p.idx === idx);
            return (
              <button
                key={idx}
                type="button"
                class={`cb-tray-item${used ? ' is-used' : ''}`}
                disabled={used}
                onClick={() => addFromTray(idx)}
              >
                <div class="cb-tray-thumb">
                  <EvidencePhoto evidence={card.photo} assets={assets} />
                </div>
                <span class="cb-tray-label">{card.label}</span>
                {!used && <Plus size={14} class="cb-tray-plus" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      )}
      <div class="cb-dock">
        {sent ? (
          <>
            <DoneMark />
            {!lobby.screenConnected && <Done view={view} lobby={lobby} size="32px" />}
          </>
        ) : (
          <button
            type="button"
            class="btn btn-primary btn-block"
            disabled={!allLinked || !task}
            onClick={() => {
              if (allLinked) {
                play('pin');
                send({ type: 'connectBoard', round: 1, placed: cleanPlaced, edges });
              }
            }}
          >
            {placed.length > 0 && !allLinked ? 'Tie Every Clue to the Suspect' : 'Lock In Board'}
          </button>
        )}
      </div>
    </section>
  );
}

/**
 * The phone as it is without its keyboard, so a page can size its picture once and keep it. A virtual keyboard
 * shrinks the viewport (and can make an upright phone look wider than tall), and anything sized from that would
 * squeeze the picture. The size is held while a text box has focus (unless the phone turns) and re-read when focus leaves.
 */
function useRestingPhone(): { style: Record<string, string>; wide: boolean } {
  const read = () => ({ h: Math.round(window.visualViewport?.height ?? window.innerHeight), w: window.innerWidth });
  const [rest, setRest] = useState(read);
  useEffect(() => {
    const typing = () => {
      const el = document.activeElement;
      return el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement;
    };
    let width = window.innerWidth;
    let timer = 0;
    const update = () => {
      const turned = window.innerWidth !== width;
      width = window.innerWidth;
      if (turned || !typing()) setRest(read());
    };
    // Focus leaving a text box: the keyboard is closing, so wait for the viewport to settle.
    const onFocusOut = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(update, 250);
    };
    const vv = window.visualViewport;
    window.addEventListener('resize', update);
    vv?.addEventListener('resize', update);
    document.addEventListener('focusout', onFocusOut);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('resize', update);
      vv?.removeEventListener('resize', update);
      document.removeEventListener('focusout', onFocusOut);
    };
  }, []);
  return { style: { '--cb-rest-h': `${rest.h}px` }, wide: rest.w > rest.h };
}

function WriteStep({ view, send, assets, lobby }: { view: CbView; send(a: CbAction): void; assets: AssetMap; lobby: Lobby }) {
  const [text, setText] = useState('');
  const sent = !!view.you?.submitted;
  const task = view.you?.writeTask;
  const clean = text.trim();
  const rest = useRestingPhone();

  useDraft(clean, (t) => send({ type: 'draft', round: 1, phase: 'write', text: t }), {
    deadline: view.deadline,
    enabled: !sent && !!task,
  });

  return (
    <section class={`cb-page cb-write-page${rest.wide ? ' is-wide' : ''}`} style={rest.style}>
      <div class="cb-head">
        <RoundDots round={1} rounds={2} noun="Round" />
        <Timer deadline={view.deadline} total={view.writeMs} />
      </div>
      <p class="cb-instruct">Write the conspiracy in a line or two.</p>
      {task && (
        <div class="cb-write-preview">
          <CaseBoardStage lead={task.lead} hand={task.hand} placed={task.placed} edges={task.edges} assets={assets} />
        </div>
      )}
      <div class="cb-field">
        <textarea
          class="input cb-textarea"
          maxLength={MAX_STORY_CHARS}
          placeholder="What is really going on here?"
          aria-label="Conspiracy story"
          value={text}
          disabled={sent}
          onInput={(e) => setText((e.target as HTMLTextAreaElement).value)}
        />
      </div>
      <div class="cb-dock">
        {sent ? (
          <>
            <DoneMark />
            {!lobby.screenConnected && <Done view={view} lobby={lobby} size="32px" />}
          </>
        ) : (
          <button
            type="button"
            class="btn btn-primary btn-block"
            disabled={!clean || !task}
            onClick={() => {
              if (clean && task) {
                play('stamp');
                send({ type: 'writeStory', round: 1, text: clean });
              }
            }}
          >
            Pin Conspiracy
          </button>
        )}
      </div>
    </section>
  );
}

function MarkStep({ view, send, assets, lobby }: { view: CbView; send(a: CbAction): void; assets: AssetMap; lobby: Lobby }) {
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const sentRef = useRef(false);
  const latest = useRef(strokes);
  latest.current = strokes;
  const sent = !!view.you?.submitted || sentRef.current;
  const task = view.you?.markTask;

  const submit = () => {
    if (sentRef.current || view.you?.submitted) return;
    sentRef.current = true;
    send({ type: 'markDraw', round: 1, strokes: latest.current });
  };

  useDraft(strokes, (st) => send({ type: 'draft', round: 1, phase: 'mark', strokes: st }), {
    deadline: view.deadline,
    enabled: !sent && strokes.length > 0,
  });

  return (
    <section class={`cb-page cb-mark-page${sent ? ' is-sent' : ''}`}>
      <div class="cb-head">
        <RoundDots round={1} rounds={2} noun="Round" />
        <Timer deadline={view.deadline} total={view.markMs} onExpire={submit} />
      </div>
      <p class="cb-instruct">Circle the proof.</p>
      {task && <p class="cb-story-note">{task.story}</p>}
      {task && (
        <ZoomMarkBoard
          lead={task.lead}
          hand={task.hand}
          placed={task.placed}
          edges={task.edges}
          assets={assets}
          strokes={strokes}
          onChange={setStrokes}
          disabled={sent}
        />
      )}
      <div class="cb-dock">
        {sent ? (
          <>
            <DoneMark />
            {!lobby.screenConnected && <Done view={view} lobby={lobby} size="32px" />}
          </>
        ) : (
          <button
            type="button"
            class={`btn ${strokes.length ? 'btn-primary' : ''} btn-block`}
            onClick={submit}
          >
            {strokes.length ? 'Submit Marks' : 'Leave Unmarked'}
          </button>
        )}
      </div>
    </section>
  );
}

function CaseVotePhone({ view, send, assets, lobby }: { view: CbView; send(a: CbAction): void; assets: AssetMap; lobby: Lobby }) {
  const cv = view.caseVote!;
  const clock = useShowClock(view.revealAt, cv.showMs, cv.cases.length);
  const showIdx = clock.idx;
  const { storyOn, marksOn } = useShowBeats(clock, cv.showMs, view.sub === 'show' && !lobby.screenConnected);
  const [ranking, setRanking] = useState<string[]>([]);

  if (view.sub === 'show') {
    if (lobby.screenConnected) {
      return (
        <section class="cb-page cb-center-body">
          <LookUp lobby={lobby} words="Inspect the conspiracies" />
        </section>
      );
    }
    const board = showIdx >= 0 ? cv.cases[showIdx] : cv.cases[0];
    return (
      <section class="cb-page">
        <div class="cb-head">
          <span class="eyebrow">Case {Math.max(1, showIdx + 1)} / {cv.cases.length}</span>
          <span class="eyebrow">Evidence Review</span>
        </div>
        {board && (
          <div class="cb-show-case" key={board.id}>
            <CaseBoardStage
              lead={board.lead}
              hand={board.hand}
              placed={board.placed}
              edges={board.edges}
              assets={assets}
              markAsset={marksOn ? board.markAsset : null}
              animateStrokes={prefersReducedMotion() ? false : 1100}
            />
            <div class={`cb-headline-card${storyOn ? ' k-pop' : ' is-hidden'}`}>
              <p class="cb-headline-text">{board.story}</p>
            </div>
          </div>
        )}
      </section>
    );
  }

  if (view.sub === 'tally') {
    if (lobby.screenConnected) {
      return (
        <section class="cb-page cb-center-body">
          <LookUp lobby={lobby} words="Top 3 advance!" />
          <PointsNote lines={view.you?.earned ?? []} />
        </section>
      );
    }
    return (
      <section class="cb-page">
        <div class="cb-head">
          <RoundDots round={1} rounds={2} noun="Round" />
          <span class="eyebrow">Top 3 Advance</span>
        </div>
        <ul class="cb-tally-list">
          {cv.cases.map((c) => (
            <li key={c.id} class={`cb-tally-card${c.topRank ? ' is-win' : ' is-archived'}`}>
              <div class="g-spread">
                <span class="cb-rank-tag">{c.topRank ? `#${c.topRank} Advancing` : 'Archived'}</span>
                <span class="cb-vote-badge">{c.rankScore ?? 0}</span>
              </div>
              <p class="cb-tally-headline">{c.story}</p>
              <div class="cb-tally-authors">
                {c.builder && <PlayerChip lobby={lobby} id={c.builder} size="24px" />}
                {c.annotator && <PlayerChip lobby={lobby} id={c.annotator} size="24px" />}
              </div>
            </li>
          ))}
        </ul>
        <PointsNote lines={view.you?.earned ?? []} />
      </section>
    );
  }

  const submitted = view.you?.caseVote ?? null;
  const needed = view.you?.ranksNeeded ?? 0;
  const banned = new Set(view.you?.bannedCaseIds ?? []);
  const activePick = submitted ?? ranking;

  const togglePick = (id: string) => {
    if (submitted || banned.has(id)) return;
    setRanking((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= needed) return [...prev.slice(0, needed - 1), id];
      return [...prev, id];
    });
  };

  const nextRank = activePick.length + 1;
  const instruct =
    needed === 1
      ? 'Tap your favorite conspiracy.'
      : `Tap your top ${needed} conspiracies in order (#1-${needed}).`;

  return (
    <section class="cb-page is-scroll">
      <div class="cb-head">
        <RoundDots round={1} rounds={2} noun="Round" />
        <Timer deadline={view.deadline} total={CASE_VOTE_MS} />
      </div>
      <p class="cb-instruct">{instruct}</p>
      <div class="cb-rank-list is-scroll" role="group" aria-label="Rank best conspiracies">
        {cv.cases.map((c) => {
          const isBanned = banned.has(c.id);
          const rankIdx = activePick.indexOf(c.id);
          const rank = rankIdx >= 0 ? rankIdx + 1 : null;
          return (
            <button
              key={c.id}
              type="button"
              class={`cb-rank-card${rank ? ' is-picked' : ''}`}
              disabled={isBanned || !!submitted}
              aria-pressed={rank !== null}
              onClick={() => togglePick(c.id)}
            >
              <div class="cb-rank-mini-board">
                <CaseBoardStage
                  lead={c.lead}
                  hand={c.hand}
                  placed={c.placed}
                  edges={c.edges}
                  assets={assets}
                  markAsset={c.markAsset}
                />
              </div>
              <span class="cb-rank-headline">{c.story}</span>
              {rank !== null ? (
                <span class="cb-rank-badge">#{rank}</span>
              ) : isBanned ? (
                <Lock size={18} class="cb-own-lock" aria-label="Yours" />
              ) : null}
            </button>
          );
        })}
      </div>
      <div class="cb-dock">
        {submitted ? (
          <>
            <DoneMark />
            {!lobby.screenConnected && <Done view={view} lobby={lobby} size="32px" />}
          </>
        ) : (
          <button
            type="button"
            class="btn btn-primary btn-block"
            disabled={ranking.length !== needed}
            onClick={() => {
              if (ranking.length === needed) {
                play('pin');
                send({ type: 'caseVote', round: 1, ranking });
              }
            }}
          >
            {ranking.length === needed
              ? needed === 1
                ? 'Lock In Vote'
                : `Lock In Top ${needed}`
              : `Pick #${nextRank} of ${needed}`}
          </button>
        )}
      </div>
    </section>
  );
}

function GrandPickStep({ view, send, assets, lobby }: { view: CbView; send(a: CbAction): void; assets: AssetMap; lobby: Lobby }) {
  const [sel, setSel] = useState<string | null>(null);
  const locked = view.you?.pick ?? null;
  const chosen = locked?.id ?? sel;

  return (
    <section class="cb-page is-scroll cb-pick-page">
      <div class="cb-head">
        <RoundDots round={2} rounds={2} noun="Round" />
        <Timer deadline={view.deadline} total={GRAND_PICK_MS} />
      </div>
      <p class="cb-instruct">Who is the Mastermind behind all 3?</p>
      {!lobby.screenConnected && <TopCaseStrip topCases={view.topCases} />}
      <div class={`cb-pick-grid is-scroll${view.cast.length <= 4 ? ' is-two' : ''}`} role="radiogroup" aria-label="Pick the Mastermind">
        {view.cast.map((m: CastMember) => (
          <button
            key={m.id}
            type="button"
            role="radio"
            aria-checked={chosen === m.id}
            class={`cb-pick-tile${chosen === m.id ? ' is-chosen' : ''}`}
            disabled={!!locked}
            onClick={() => {
              play('pin');
              setSel(m.id);
            }}
          >
            <EvidencePhoto evidence={m.photo} assets={assets} />
            <span class="cb-pick-name">{m.label}</span>
            {chosen === m.id && (
              <span class="cb-pick-check" aria-hidden="true">
                <Check size={18} strokeWidth={3.5} />
              </span>
            )}
          </button>
        ))}
      </div>
      <div class="cb-dock">
        {locked ? (
          <>
            <DoneMark />
            {!lobby.screenConnected && <Done view={view} lobby={lobby} size="32px" />}
          </>
        ) : (
          <button
            type="button"
            class="btn btn-primary btn-block"
            disabled={!sel}
            onClick={() => {
              if (sel) {
                play('pin');
                send({ type: 'grandPick', round: 2, choice: sel });
              }
            }}
          >
            <Lock aria-hidden="true" size={20} />
            <span>Pin the Mastermind</span>
          </button>
        )}
      </div>
    </section>
  );
}

function GrandWriteStep({ view, send, assets, lobby }: { view: CbView; send(a: CbAction): void; assets: AssetMap; lobby: Lobby }) {
  const [text, setText] = useState('');
  const sent = !!view.you?.submitted;
  const clean = text.trim();
  const pick = view.you?.pick;
  const rest = useRestingPhone();

  useDraft(clean, (t) => send({ type: 'draft', round: 2, phase: 'grand-write', text: t }), {
    deadline: view.deadline,
    enabled: !sent,
  });

  return (
    <section class={`cb-page cb-master-write${rest.wide ? ' is-wide' : ''}`} style={rest.style}>
      <div class="cb-head">
        <RoundDots round={2} rounds={2} noun="Round" />
        <Timer deadline={view.deadline} total={view.writeMs} />
      </div>
      <p class="cb-instruct">Tie all 3 conspiracies to {pick?.label ?? 'your Mastermind'} in a line or two.</p>
      {pick && (
        <div class="cb-master-preview">
          <EvidenceMedia evidence={pick.photo} assets={assets} caption={pick.label} stamp="MASTERMIND" pin="pin" />
        </div>
      )}
      {!lobby.screenConnected && <TopCaseStrip topCases={view.topCases} />}
      <div class="cb-field">
        <textarea
          class="input cb-textarea"
          maxLength={MAX_STORY_CHARS}
          placeholder="What is the Mastermind really up to?"
          aria-label="Grand Conspiracy story"
          value={text}
          disabled={sent}
          onInput={(e) => setText((e.target as HTMLTextAreaElement).value)}
        />
      </div>
      <div class="cb-dock">
        {sent ? (
          <>
            <DoneMark />
            {!lobby.screenConnected && <Done view={view} lobby={lobby} size="32px" />}
          </>
        ) : (
          <button
            type="button"
            class="btn btn-primary btn-block"
            disabled={!clean}
            onClick={() => clean && send({ type: 'grandWrite', round: 2, text: clean })}
          >
            Pin Grand Conspiracy
          </button>
        )}
      </div>
    </section>
  );
}

function GrandVotePhone({ view, send, assets, lobby }: { view: CbView; send(a: CbAction): void; assets: AssetMap; lobby: Lobby }) {
  const grand = view.grand!;
  const theories = grand.theories ?? [];
  const clock = useShowClock(view.revealAt, grand.showMs, theories.length);
  const { storyOn } = useShowBeats(clock, grand.showMs, view.sub === 'show' && !lobby.screenConnected);
  const [sel, setSel] = useState<string | null>(null);

  if (view.sub === 'show') {
    if (lobby.screenConnected) {
      return (
        <section class="cb-page cb-center-body">
          <LookUp lobby={lobby} words="Meet the Masterminds" />
        </section>
      );
    }
    const cur = clock.idx >= 0 ? theories[clock.idx] : theories[0];
    return (
      <section class="cb-page">
        <div class="cb-head">
          <span class="eyebrow">Mastermind {Math.max(1, clock.idx + 1)} / {theories.length}</span>
          <span class="eyebrow">Grand Conspiracy #{cur?.num ?? 1}</span>
        </div>
        {cur && (
          <div class="cb-show-case" key={cur.id}>
            <div class="cb-master-preview">
              <EvidenceMedia evidence={cur.photo} assets={assets} caption={cur.label} stamp={`#${cur.num}`} pin="pin" />
            </div>
            <TopCaseStrip topCases={view.topCases} />
            <div class={`cb-headline-card${storyOn ? ' k-pop' : ' is-hidden'}`}>
              <p class="cb-headline-text">“{cur.text}”</p>
            </div>
          </div>
        )}
      </section>
    );
  }

  const ownId = view.you?.ownTheoryId;
  const picked = view.you?.grandVote ?? null;
  const chosen = picked ?? sel;

  return (
    <section class="cb-page is-scroll">
      <div class="cb-head">
        <RoundDots round={2} rounds={2} noun="Round" />
        <Timer deadline={view.deadline} total={GRAND_VOTE_MS} />
      </div>
      <p class="cb-instruct">Which Grand Conspiracy is best?</p>
      <div class="cb-gv-list is-scroll" role="radiogroup" aria-label="Vote for the best Grand Conspiracy">
        {theories.map((t) => {
          const own = t.id === ownId;
          const isChosen = chosen === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="radio"
              aria-checked={isChosen}
              class={`cb-gv-card${isChosen ? ' is-chosen' : ''}`}
              disabled={own || picked !== null}
              onClick={() => {
                play('pin');
                setSel(t.id);
              }}
            >
              <span class="cb-gv-photo">
                <EvidencePhoto evidence={t.photo} assets={assets} />
              </span>
              <span class="cb-gv-text">
                <span class="cb-gv-name">
                  #{t.num} {t.label}
                </span>
                <span class="cb-gv-story">{t.text}</span>
              </span>
              {own && <Lock size={18} class="cb-own-lock" aria-label="Yours" />}
              {isChosen && !own && <Check size={20} strokeWidth={3.5} class="cb-own-lock" aria-label="Your pick" />}
            </button>
          );
        })}
      </div>
      <div class="cb-dock">
        {picked !== null ? (
          <>
            <DoneMark />
            {!lobby.screenConnected && <Done view={view} lobby={lobby} size="32px" />}
          </>
        ) : (
          <button
            type="button"
            class="btn btn-primary btn-block"
            disabled={!sel}
            onClick={() => {
              if (sel) {
                play('pin');
                send({ type: 'grandVote', round: 2, choice: sel });
              }
            }}
          >
            Lock In Vote
          </button>
        )}
      </div>
    </section>
  );
}

function FinaleView({
  view,
  assets,
  lobby,
  screen,
}: {
  view: CbView;
  assets: AssetMap;
  lobby: Lobby;
  screen: boolean;
}) {
  const grand = view.grand!;
  const theories = grand.theories ?? [];
  const canon = theories.find((t) => t.id === grand.canonId) ?? theories[0];
  const authorName = canon?.by ? (playerOf(lobby, canon.by)?.name ?? 'Royal Court') : 'Royal Court';
  if (screen) {
    return (
      <section class="cb-screen cb-finale-screen">
        <div class="cb-screen-top">
          <span class="eyebrow">Grand Conspiracy</span>
          <Timer deadline={view.deadline} total={FINALE_MS} quiet />
        </div>
        <GrandBoardWeb
          topCases={view.topCases}
          center={canon ? { photo: canon.photo, label: canon.label } : null}
          assets={assets}
          stamp="CASE CLOSED"
          showRanks
          zoomReveal
        />
        {canon && (
          <div class="cb-canon-banner k-pop">
            <p class="cb-canon-quote">“{canon.text}”</p>
            <div class="cb-canon-by">
              {canon.by && <PlayerChip lobby={lobby} id={canon.by} size={u(4.5)} />}
              <span class="cb-vote-badge">{canon.votes ?? 0} votes</span>
            </div>
          </div>
        )}
      </section>
    );
  }

  return (
    <section class="cb-page cb-finale-phone">
      <div class="cb-head">
        <span class="eyebrow">Grand Conspiracy</span>
        <Timer deadline={view.deadline} total={FINALE_MS} quiet />
      </div>
      {lobby.screenConnected ? (
        <div class="cb-finale-lookup">
          <LookUp lobby={lobby} words="Case closed" />
        </div>
      ) : (
        <div class="cb-canon-card">
          <span class="cb-stamp is-static">CASE CLOSED</span>
          {canon && <EvidenceMedia evidence={canon.photo} assets={assets} caption={canon.label} pin="pin" />}
          {canon && (
            <>
              <p class="cb-canon-quote">“{canon.text}”</p>
              {canon.by && <PlayerChip lobby={lobby} id={canon.by} size="28px" />}
            </>
          )}
        </div>
      )}
      <PointsNote lines={view.you?.earned ?? []} />
      <div class="cb-dock">
        {canon && (
          <KeepsakeButton
            label="Share the board"
            make={() =>
              boardKeepsake({
                masterPhoto: canon.photo,
                masterLabel: canon.label,
                topCases: view.topCases,
                canonTheory: canon.text,
                canonAuthor: authorName,
                assets,
              })
            }
          />
        )}
      </div>
    </section>
  );
}

// ---------- TV Corkboard layouts ----------

/** Rows and columns for a fit-to-screen grid of `n` tiles (4 to 12 players): 4x1, 3x2, 4x2, 3x3, 4x3. */
function gridDims(n: number): { cols: number; rows: number } {
  const rows = n <= 4 ? 1 : n <= 8 ? 2 : 3;
  return { cols: Math.max(1, Math.ceil(n / rows)), rows };
}

type Pt = { x: number; y: number };

/** Which edge of the Mastermind card each board's string leaves from: the sides for one or two boards, the bottom for the middle of three. */
function stringSides(n: number): Array<'left' | 'bottom' | 'right'> {
  return n >= 3 ? ['left', 'bottom', 'right'] : n === 2 ? ['left', 'right'] : ['left'];
}

/**
 * The strings' endpoints in the board's layout pixels. Rects are read live, then divided by the board's
 * current scale and taken from its origin, so the zoom and the pan (which only scale and translate) cancel out.
 */
function measureWeb(board: HTMLElement, center: HTMLElement, row: HTMLElement) {
  const b = board.getBoundingClientRect();
  const k = board.offsetWidth > 0 ? b.width / board.offsetWidth : 1;
  const at = (x: number, y: number): Pt => ({ x: (x - b.left) / k, y: (y - b.top) / k });
  const card = (center.firstElementChild ?? center).getBoundingClientRect();
  const clusters = Array.from(row.querySelectorAll<HTMLElement>('.cb-web-cluster-board'));
  const sides = stringSides(clusters.length);
  const strings = clusters.map((el, i): [Pt, Pt] => {
    const side = sides[i];
    const from =
      side === 'left'
        ? at(card.left, card.top + card.height / 2)
        : side === 'right'
          ? at(card.right, card.top + card.height / 2)
          : at(card.left + card.width / 2, card.bottom);
    // The suspect's pin, or the top of the board if it has none.
    const pin = el.querySelector('.cb-board-lead .cb-pin')?.getBoundingClientRect();
    const r = pin ?? el.getBoundingClientRect();
    return [from, at(r.left + r.width / 2, pin ? r.top + r.height / 2 : r.top)];
  });
  return { w: board.offsetWidth, h: board.offsetHeight, strings };
}

function GrandBoardWeb({
  topCases,
  center,
  assets,
  stamp,
  showRanks = false,
  zoomReveal = false,
}: {
  topCases: CaseBoardView[];
  center: { photo: EvidenceRef; label: string } | null;
  assets: AssetMap;
  stamp?: string;
  showRanks?: boolean;
  zoomReveal?: boolean;
}) {
  const cols = Math.max(1, topCases.length);
  const viewportRef = useRef<HTMLDivElement>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const centerRef = useRef<HTMLDivElement>(null);
  // How far the notes hang below the viewport (px), so the camera can keep panning down to them.
  const [pan, setPan] = useState(0);
  // The strings, in the board's own layout pixels: [from the Mastermind card, to a board's pin].
  const [web, setWeb] = useState<{ w: number; h: number; strings: Array<[Pt, Pt]> } | null>(null);
  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    const board = boardRef.current;
    const row = rowRef.current;
    const center = centerRef.current;
    if (!viewport || !board || !row || !center) return;
    // Layout offsets, not bounding boxes: the zoom animation scales the board and would skew those.
    const measure = () => {
      setPan(Math.max(0, Math.ceil(row.offsetTop + row.offsetHeight - viewport.clientHeight)));
      setWeb(measureWeb(board, center, row));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(viewport);
    ro.observe(row);
    ro.observe(center);
    return () => ro.disconnect();
  }, [topCases.length, center === null]);
  const cls = ['cb-web-board', zoomReveal && 'is-zoom-reveal', pan > 0 && 'is-panning'].filter(Boolean).join(' ');
  return (
    <div class="cb-web-viewport" ref={viewportRef}>
      <div class={cls} ref={boardRef} style={pan > 0 ? { '--web-pan': `${pan}px` } : undefined}>
        {web && (
          <>
            <svg class="cb-web-strings" viewBox={`0 0 ${web.w} ${web.h}`} aria-hidden="true">
              {web.strings.map(([from, to], i) => (
                <line key={i} class="cb-web-string" x1={from.x} y1={from.y} x2={to.x} y2={to.y} />
              ))}
            </svg>
            {web.strings.map(([from], i) => (
              <span key={i} class="cb-pin cb-web-anchor" style={{ left: `${from.x}px`, top: `${from.y}px` }} aria-hidden="true" />
            ))}
          </>
        )}
        <div class="cb-web-center" ref={centerRef}>
          {center ? (
            <EvidenceMedia evidence={center.photo} assets={assets} caption={center.label} stamp={stamp} pin="pin" />
          ) : (
            <div class="cb-center-placeholder">
              <span class="cb-pin" aria-hidden="true" />
              <span>WHO IS THE MASTERMIND?</span>
            </div>
          )}
        </div>
        <div class="cb-web-top-row" ref={rowRef} style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
          {topCases.map((c, i) => (
            <div key={c.id} class="cb-web-cluster">
              <div class="cb-web-cluster-board">
                <CaseBoardStage
                  lead={c.lead}
                  hand={c.hand}
                  placed={c.placed}
                  edges={c.edges}
                  assets={assets}
                  markAsset={c.markAsset}
                  unboxed
                />
              </div>
              <div class="cb-note-card">
                <span class="cb-tape" aria-hidden="true" />
                {showRanks && <span class="cb-note-rank">#{i + 1}</span>}
                <p class="cb-note-text">{c.story}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function ScreenCaseVote({ view, assets, lobby }: { view: CbView; assets: AssetMap; lobby: Lobby }) {
  const cv = view.caseVote!;
  const clock = useShowClock(view.revealAt, cv.showMs, cv.cases.length);
  const { storyOn, marksOn } = useShowBeats(clock, cv.showMs, view.sub === 'show');

  if (view.sub === 'show') {
    const c = cv.cases[Math.max(0, clock.idx)];
    return (
      <section class="cb-screen cb-mark-show-screen">
        <div class="cb-screen-top">
          <span class="eyebrow">Case {Math.max(1, clock.idx + 1)} / {cv.cases.length}</span>
          <p class="g-title cb-screen-title">Built Conspiracies</p>
          <Timer deadline={view.deadline} total={cv.cases.length * cv.showMs} size="m" quiet />
        </div>
        {c && (
          <div class="cb-show-case-screen" key={c.id}>
            <div class="cb-show-board-hero">
              <CaseBoardStage
                lead={c.lead}
                hand={c.hand}
                placed={c.placed}
                edges={c.edges}
                assets={assets}
                markAsset={marksOn ? c.markAsset : null}
                animateStrokes={prefersReducedMotion() ? false : 1100}
              />
            </div>
            <div class={`cb-headline-card${storyOn ? ' k-pop' : ' is-hidden'}`}>
              <p class="cb-headline-text">{c.story}</p>
            </div>
          </div>
        )}
      </section>
    );
  }

  if (view.sub === 'tally') {
    const top = cv.cases.filter((c) => c.topRank !== null);
    const rest = cv.cases.filter((c) => c.topRank === null);
    return (
      <section class="cb-screen cb-tally-screen">
        <div class="cb-screen-top">
          <RoundDots round={1} rounds={2} noun="Round" size={u(2.2)} />
          <p class="g-title cb-screen-title">The Top 3 Advance</p>
        </div>
        <div class="cb-tally-tv">
          <div class="cb-tally-top">
            {top.map((c) => (
              <article key={c.id} class="cb-tally-win">
                <div class="cb-tally-win-board">
                  <span class="cb-stamp">#{c.topRank}</span>
                  <CaseBoardStage
                    lead={c.lead}
                    hand={c.hand}
                    placed={c.placed}
                    edges={c.edges}
                    assets={assets}
                    markAsset={c.markAsset}
                  />
                </div>
                <p class="cb-tally-story">{c.story}</p>
                <div class="cb-tile-credit">
                  <span class="cb-tile-authors">
                    {c.builder && <PlayerChip lobby={lobby} id={c.builder} size={u(3.2)} />}
                    {c.annotator && <PlayerChip lobby={lobby} id={c.annotator} size={u(3.2)} />}
                  </span>
                  <span class="cb-vote-badge">{c.rankScore ?? 0}</span>
                </div>
              </article>
            ))}
          </div>
          {rest.length > 0 && (
            <div class="cb-tally-rest" aria-label="Boards that did not advance">
              {rest.map((c) => (
                <div key={c.id} class="cb-tally-small">
                  <CaseBoardStage lead={c.lead} hand={c.hand} placed={c.placed} edges={c.edges} assets={assets} markAsset={c.markAsset} />
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    );
  }

  const dims = gridDims(cv.cases.length);
  return (
    <section class="cb-screen cb-mark-grid-screen">
      <div class="cb-screen-top">
        <RoundDots round={1} rounds={2} noun="Round" size={u(2.2)} />
        <p class="g-title cb-screen-title">Vote 1: Rank Your Top 3 on Your Phone</p>
        <Timer deadline={view.deadline} total={CASE_VOTE_MS} size="m" />
      </div>
      <div class="cb-fit-grid" style={{ '--cols': dims.cols, '--rows': dims.rows }}>
        {cv.cases.map((c: CaseBoardView) => (
          <div key={c.id} class="cb-fit-cell">
            <div class="cb-tile-frame is-square">
              <CaseBoardStage
                lead={c.lead}
                hand={c.hand}
                placed={c.placed}
                edges={c.edges}
                assets={assets}
                markAsset={c.markAsset}
              />
            </div>
          </div>
        ))}
      </div>
      <Done view={view} lobby={lobby} size={u(5.5)} />
    </section>
  );
}

function ScreenGrandVote({ view, assets, lobby }: { view: CbView; assets: AssetMap; lobby: Lobby }) {
  const grand = view.grand!;
  const theories = grand.theories ?? [];
  const clock = useShowClock(view.revealAt, grand.showMs, theories.length);
  const { storyOn } = useShowBeats(clock, grand.showMs, view.sub === 'show');

  if (view.sub === 'show') {
    const cur = theories[Math.max(0, clock.idx)];
    return (
      <section class="cb-screen cb-finale-screen">
        <div class="cb-screen-top">
          <span class="eyebrow">Mastermind {Math.max(1, clock.idx + 1)} / {theories.length}</span>
          <p class="g-title cb-screen-title">Grand Conspiracy #{cur?.num ?? 1}</p>
          <Timer deadline={view.deadline} total={theories.length * grand.showMs} size="m" quiet />
        </div>
        {cur && (
          <div class="cb-grand-showcase" key={cur.id}>
            <GrandBoardWeb
              topCases={view.topCases}
              center={{ photo: cur.photo, label: cur.label }}
              assets={assets}
              stamp={`#${cur.num}`}
              zoomReveal
            />
          </div>
        )}
        {cur && (
          <div class={`cb-canon-banner${storyOn ? ' k-pop' : ' is-hidden'}`}>
            <p class="cb-canon-quote">“{cur.text}”</p>
          </div>
        )}
      </section>
    );
  }

  const dims = gridDims(theories.length);
  return (
    <section class="cb-screen cb-mark-grid-screen">
      <div class="cb-screen-top">
        <RoundDots round={2} rounds={2} noun="Round" size={u(2.2)} />
        <p class="g-title cb-screen-title">Vote 2: Pick the Best Grand Conspiracy</p>
        <Timer deadline={view.deadline} total={GRAND_VOTE_MS} size="m" />
      </div>
      <div class="cb-fit-grid" style={{ '--cols': dims.cols, '--rows': dims.rows }}>
        {theories.map((t) => (
          <div key={t.id} class="cb-fit-cell">
            <div class="cb-tile-frame is-photo">
              <div class="cb-grand-tile-photo">
                <EvidencePhoto evidence={t.photo} assets={assets} />
                <span class="cb-photo-vote-num">#{t.num}</span>
              </div>
              <p class="cb-chin">{t.label}</p>
            </div>
          </div>
        ))}
      </div>
      <Done view={view} lobby={lobby} size={u(5.5)} />
    </section>
  );
}

// ---------- Root exports ----------

function Player({ view, send, assets: _a, lobby }: PlayerProps<CbView, CbAction>) {
  useCbCues(view);
  const assets = useAssets(assetIds(view));

  const body = (() => {
    switch (view.phase) {
      case 'drop-person':
        return <ClueDropStep view={view} send={send} assets={assets} lobby={lobby} step="person" />;
      case 'drop-item':
        return <ClueDropStep view={view} send={send} assets={assets} lobby={lobby} step="item" />;
      case 'connect':
        return <ConnectStep view={view} send={send} assets={assets} lobby={lobby} />;
      case 'write':
        return <WriteStep view={view} send={send} assets={assets} lobby={lobby} />;
      case 'mark':
        return <MarkStep view={view} send={send} assets={assets} lobby={lobby} />;
      case 'case-vote':
        return <CaseVotePhone view={view} send={send} assets={assets} lobby={lobby} />;
      case 'grand-pick':
        return <GrandPickStep view={view} send={send} assets={assets} lobby={lobby} />;
      case 'grand-write':
        return <GrandWriteStep view={view} send={send} assets={assets} lobby={lobby} />;
      case 'grand-vote':
        return <GrandVotePhone view={view} send={send} assets={assets} lobby={lobby} />;
      case 'finale':
      case 'done':
      default:
        return <FinaleView view={view} assets={assets} lobby={lobby} screen={false} />;
    }
  })();

  return <div class="cb-root g-fill">{body}</div>;
}

function Screen({ view, assets: _a, lobby }: ScreenProps<CbView>) {
  useCbCues(view);
  const assets = useAssets(assetIds(view));
  const active = view.players.length - view.gone.length;

  switch (view.phase) {
    case 'drop-person':
    case 'drop-item':
    case 'connect':
    case 'write':
    case 'mark': {
      const title =
        view.phase === 'drop-person'
          ? 'Snap a suspect in the room and name them'
          : view.phase === 'drop-item'
            ? 'Snap a clue and title it'
            : view.phase === 'connect'
              ? 'Pin the clues and tie the red strings'
              : view.phase === 'write'
                ? 'Write the conspiracy behind the board'
                : 'Circle the proof in red';
      return (
        <section class="cb-screen cb-center-screen">
          {view.round > 0 && <RoundDots round={view.round} rounds={2} noun="Round" size={u(2.4)} />}
          <p class="g-title cb-screen-title">{title}</p>
          <Timer deadline={view.deadline} total={phaseTotalMs(view)} size="m" />
          <Done view={view} lobby={lobby} size={u(active > 10 ? 5.5 : 8)} />
        </section>
      );
    }
    case 'case-vote':
      return <ScreenCaseVote view={view} assets={assets} lobby={lobby} />;
    case 'grand-pick':
    case 'grand-write': {
      const title =
        view.phase === 'grand-pick'
          ? 'Pick the Mastermind behind all 3'
          : 'Write the Grand Conspiracy that ties all 3 together';
      return (
        <section class="cb-screen cb-master-screen">
          <div class="cb-screen-top">
            <RoundDots round={2} rounds={2} noun="Round" size={u(2.2)} />
            <p class="g-title cb-screen-title">{title}</p>
            <Timer deadline={view.deadline} total={phaseTotalMs(view)} size="m" />
          </div>
          <GrandBoardWeb topCases={view.topCases} center={null} assets={assets} showRanks />
          <Done view={view} lobby={lobby} size={u(5.5)} />
        </section>
      );
    }
    case 'grand-vote':
      return <ScreenGrandVote view={view} assets={assets} lobby={lobby} />;
    case 'finale':
    case 'done':
    default:
      return <FinaleView view={view} assets={assets} lobby={lobby} screen />;
  }
}

const steps: HowSteps = [
  { icon: Camera, text: 'Take photos of a friend and a clue.' },
  { icon: Spline, text: 'Link the photos, then invent a story.' },
  { icon: Trophy, text: 'Vote for the best story. Votes score.' },
];

/** What to do right now, per phase (ClientGameModule.now): the same words for everyone. */
const NOW: Record<CbView['phase'], string | null> = {
  'drop-person': 'Take a photo of a suspect, or deal a royal card, and name it.',
  'drop-item': 'Take a photo of a clue, or deal a royal card, and title it.',
  connect: 'Pin the clues to your board and tie red strings between them.',
  write: 'Write the conspiracy behind another player’s board.',
  mark: 'Circle the proof in red on the board you wrote about.',
  'case-vote': 'Rank your favourite conspiracies. The top three move on.',
  'grand-pick': 'Pick the Mastermind behind all three winning boards.',
  'grand-write': 'Write a Grand Conspiracy that ties all three boards together.',
  'grand-vote': 'Vote for the best Grand Conspiracy.',
  finale: 'See the winning Grand Conspiracy.',
  done: null,
};
/** A vote shows every entry first, and the board vote ends on its count. */
const CASE_VOTE_STEPS: Partial<Record<NonNullable<CbView['sub']>, string>> = {
  show: 'Read each board. The vote comes next.',
  tally: 'See which three conspiracies move on.',
};
const now = (view: CbView) => {
  if (view.phase === 'case-vote' && view.sub) return CASE_VOTE_STEPS[view.sub] ?? NOW[view.phase];
  if (view.phase === 'grand-vote' && view.sub === 'show') return 'Read every Grand Conspiracy. The vote comes next.';
  return NOW[view.phase];
};

function Rules() {
  return (
    <RulesSheet
      story="King Mustard's soup has vanished again, and the whole court is whispering. Snap your friends as suspects, pin the clues to the corkboard, tie red strings between them, and write the conspiracy that fits. Only the best three reach the grand finale, where one Mastermind is blamed for them all."
      how={[
        'Snap: take a photo of a friend in the room and name them, then snap a clue and title it. Shuffle deals a royal card instead.',
        'Connect: pin a suspect, a friend and two clues to the cork, then tie red strings between them. Link two cards again to cut the string.',
        'Write and mark: write the conspiracy behind another player’s board in a line or two, then circle the proof in red.',
        'Vote 1: rank your favorite conspiracies. The top 3 move on.',
        'Mastermind: pick who is behind all 3, write the Grand Conspiracy in a line or two, then vote for the best one.',
      ]}
      scoring={[
        'Vote 1: +150 for a 1st choice, +100 for a 2nd and +50 for a 3rd, to both the board’s builder and its writer.',
        'Vote 2: +200 for each vote your Grand Conspiracy wins.',
      ]}
      note="Photos stay inside your room and vanish when it closes."
    />
  );
}

export default { Player: hostPlayer(Player, useHost), Screen: hostScreen(Screen, useHost), Rules, steps, now, welcome: moment } satisfies ClientGameModule;
