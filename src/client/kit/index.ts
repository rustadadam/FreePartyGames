// The shared game UI kit. Import from here: `import { Timer, Vote } from '../../client/kit'`.
// Props are documented in docs/DESIGN.md (Kit). Styles load once with the shell.
export { Avatar, inkOn, initialOf, type AvatarProps } from './Avatar';
export { DrawingCanvas, DEFAULT_COLORS, DEFAULT_WIDTHS, type DrawingCanvasProps } from './DrawingCanvas';
export { KeepsakeButton, type KeepsakeButtonProps } from './KeepsakeButton';
export {
  SITE_NAME,
  canShareFiles,
  deliverKeepsake,
  drawStrokesBox,
  keepsakeFont,
  keepsakeHost,
  loadKeepsakeFonts,
  makeKeepsake,
  renderKeepsake,
  wrapText,
  type KeepsakeResult,
  type KeepsakeSpec,
} from './keepsake';
export { StrokeView, type StrokeViewProps } from './StrokeView';
export { Timer, type TimerProps } from './Timer';
export { Vote, type VoteOption, type VoteProps } from './Vote';
export { PromptCard, type PromptCardProps } from './PromptCard';
export { ExpandableText, type ExpandableTextProps } from './ExpandableText';
export { RevealStage, useRevealStep, type RevealStageProps } from './RevealStage';
export { QR, type QRProps } from './QR';
export { RoleCard, type RoleCardProps } from './RoleCard';
export { PointsNote, type PointsLine, type PointsNoteProps } from './PointsNote';
export { RulesSheet, type RulesSheetProps } from './RulesSheet';
export { HowStepsList, type HowStep, type HowSteps, type HowStepsListProps } from './HowSteps';
export { PlayerChip, playerOf, type PlayerChipProps } from './PlayerChip';
export { DoneWall, type DoneWallProps } from './DoneWall';
export { RoundDots, type RoundDotsProps } from './RoundDots';
export { LookUp, type LookUpProps } from './LookUp';
export { Cameo, CAMEO_HOLD_MS, type CameoCue, type CameoProps, type CameoShot } from './Cameo';
export { u } from './units';
export { useDraft, type UseDraftOptions } from './useDraft';
export { useServerClock, useServerNow, usePaused, useAssets, useAsset, useEphemeral } from './hooks';
// Sound effects: games trigger cues through these, never Web Audio directly (docs/DESIGN.md, Sound).
export {
  sfx,
  defineSfx,
  pentatonic,
  useSfxCount,
  useSfxCue,
  useSfxHold,
  type PlayOpts,
  type Recipe,
  type SfxName,
  type Sound,
  type Voice,
} from '../audio/sfx';
export { defineClips, type ClipPlayOpts, type ClipSpec } from '../audio/clips';
export { defineMoments, firstTimeInRoom, routine, useHostCue, HOST_DELAY_MS, QUIET_MS, ROUTINE_CHANCE, type HostCue, type MomentSpec } from './moments';
export type { ServerClock } from '../net/clock';
export * from '../../shared/strokes';
