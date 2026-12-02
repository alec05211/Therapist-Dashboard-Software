import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type MouseEvent, type SyntheticEvent } from "react";
import { CollapsibleContentPanel } from "@/components/collapsible-content-panel";
import { TranscriptScrollReader } from "@/components/session-review/transcript-scroll-reader";
import { ClinicalNote } from "@/components/session-review/clinical-note";
import type { ClientJourneyEntry, LongitudinalRecordContext, Transcript, TranscriptListItem } from "@/lib/types";
import { FloatingQuoteInspector, useQuoteProposals } from "@/components/session-review/quote-review";
import { shouldReduceMotion } from "@/lib/appearance-preferences";

type Props = {
  transcript: Transcript | null;
  recordContext?: LongitudinalRecordContext;
  sessionId?: string;
  readOnly?: boolean;
  showTranscript?: boolean;
  showClinicalNote?: boolean;
  activeSegment?: number;
  isPlaying?: boolean;
  onPlaySegment?: (index: number) => void;
  onAudioTimeUpdate?: (event: SyntheticEvent<HTMLAudioElement>) => void;
  onAudioPlay?: () => void;
  onAudioPause?: () => void;
  onAudioEnded?: () => void;
  initialClinicalNoteStatus?: TranscriptListItem["clinical_note_status"];
  clinicalNoteExpanded?: boolean;
  onClinicalNoteExpandedChange?: (expanded: boolean) => void;
  transcriptExpanded?: boolean;
  onTranscriptExpandedChange?: (expanded: boolean) => void;
};

const formatTime = (seconds: number) => {
  const safe = Number.isFinite(seconds) ? seconds : 0;
  return `${Math.floor(safe / 60)}:${Math.floor(safe % 60).toString().padStart(2, "0")}`;
};

export function TranscriptViewer({ transcript, recordContext, sessionId, readOnly = false, showTranscript = true, showClinicalNote = true, activeSegment: controlledSegment, isPlaying: controlledPlaying, onPlaySegment, onAudioTimeUpdate, onAudioPlay, onAudioPause, onAudioEnded, initialClinicalNoteStatus, clinicalNoteExpanded, onClinicalNoteExpandedChange, transcriptExpanded: controlledExpanded, onTranscriptExpandedChange }: Props) {
  const transcriptId = useId();
  const quotes = useQuoteProposals(readOnly ? undefined : recordContext, sessionId);
  const [openClaimIds, setOpenClaimIds] = useState<string[]>([]);
  const [activeClaimId, setActiveClaimId] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [playingSegment, setPlayingSegment] = useState(-1);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const activeSegment = controlledSegment ?? playingSegment;
  const isPlaying = controlledPlaying ?? playing;
  const [internalExpanded, setInternalExpanded] = useState(false);
  const expanded = controlledExpanded ?? internalExpanded;
  const onTranscriptExpandedChangeRef = useRef(onTranscriptExpandedChange);
  useEffect(() => { onTranscriptExpandedChangeRef.current = onTranscriptExpandedChange; }, [onTranscriptExpandedChange]);
  const setExpanded = useCallback((next: boolean) => {
    if (controlledExpanded === undefined) setInternalExpanded(next);
    onTranscriptExpandedChangeRef.current?.(next);
  }, [controlledExpanded]);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const audio = useRef<HTMLAudioElement>(null);
  const activeSegmentElement = useRef<HTMLLIElement>(null);
  const suppressPlaybackAutoExpand = useRef(false);

  const previousActiveSegment = useRef(-1);
  useEffect(() => {
    const previous = previousActiveSegment.current;
    previousActiveSegment.current = activeSegment;
    if (activeSegment < 0) {
      suppressPlaybackAutoExpand.current = false;
      return;
    }
    if (activeSegment === previous || suppressPlaybackAutoExpand.current) return;
    const frame = window.requestAnimationFrame(() => setExpanded(true));
    return () => window.cancelAnimationFrame(frame);
  }, [activeSegment, setExpanded]);

  useEffect(() => {
    if (activeSegment < 0 || !expanded) return;
    const frame = window.requestAnimationFrame(() => {
      const element = activeSegmentElement.current;
      if (!element) return;
      const container = element.closest(".transcript-reader-scroll");
      if (!container) return;
      const bounds = element.getBoundingClientRect();
      const viewport = container.getBoundingClientRect();
      if (bounds.top >= viewport.top && bounds.bottom <= viewport.bottom) return;
      container.scrollBy({
        top: bounds.top < viewport.top ? bounds.top - viewport.top : bounds.bottom - viewport.bottom,
        behavior: shouldReduceMotion() ? "auto" : "smooth",
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeSegment, expanded]);

  const playSegment = (index: number) => {
    if (onPlaySegment) { onPlaySegment(index); return; }
    const player = audio.current;
    if (!player) return;
    setPlaybackError(null);
    if (activeSegment === index && !player.paused) { player.pause(); return; }
    player.currentTime = transcript?.segments[index].start ?? 0;
    setPlayingSegment(index);
    void player.play().catch(() => setPlaybackError("Audio playback could not start. Please try again."));
  };
  const togglePlayback = () => {
    if (!audio.current) return;
    if (audio.current.paused) void audio.current.play().catch(() => setPlaybackError("Audio playback could not start. Please try again."));
    else audio.current.pause();
  };
  const seek = (value: string) => {
    if (!audio.current) return;
    const time = Number(value);
    audio.current.currentTime = time;
    setCurrentTime(time);
  };
  const changeVolume = (value: string) => {
    if (!audio.current) return;
    const next = Number(value);
    audio.current.volume = next;
    setVolume(next);
  };
  const isGuidanceInteraction = (target: EventTarget) =>
    target instanceof Element && Boolean(target.closest("[data-no-segment-playback]"));

  if (!transcript) return <section className="w-full rounded-2xl border border-stone-200 bg-white p-5 shadow-sm [&>section:first-of-type]:mt-0" aria-label="Session materials"><p className="text-sm text-stone-500">Choose a completed session to review its associated materials.</p></section>;

  const quoteEntriesForSegment = (index: number) => quotes.entries.filter(entry => entry.evidence.some(source => source.session_id === sessionId && source.segment_index === index && source.quote?.trim() === transcript.segments[index]?.text.trim()));
  const proposedClaimCount = transcript.segments.reduce((count, _segment, index) => count + Number(quoteEntriesForSegment(index).length > 0), 0);
  const summary = transcript.segments.length
    ? `${transcript.segments.length} ${readOnly ? "segments" : "timestamped segments"}${readOnly || proposedClaimCount === 0 ? "" : ` · ${proposedClaimCount} proposed evidence ${proposedClaimCount === 1 ? "claim" : "claims"}`}`
    : "No speech detected";
  const openClaimEntries = quotes.entries.filter((entry) => openClaimIds.includes(entry.id));
  const activeClaim = quotes.entries.find((entry) => entry.id === activeClaimId) ?? null;
  const claimIncludesSegment = (entry: ClientJourneyEntry | null, index: number) => Boolean(entry?.evidence.some(
    (source) => source.session_id === sessionId && source.segment_index === index
      && source.quote?.trim() === transcript.segments[index]?.text.trim(),
  ));
  const closeClaim = (claimId: string) => {
    setOpenClaimIds((current) => current.filter((id) => id !== claimId));
    setActiveClaimId((current) => current === claimId
      ? openClaimIds.find((id) => id !== claimId) ?? null
      : current);
  };
  const saveClaim = (entry: ClientJourneyEntry, dismissedEntryIds: string[]) => {
    quotes.onSaved(entry, dismissedEntryIds);
    closeClaim(entry.id);
  };

  const previewOnly = !expanded;
  const transcriptRows = (
    <ol className="list-none space-y-1 px-4 pb-4 pt-1">
            {(previewOnly ? transcript.segments.slice(0, 5) : transcript.segments).map((segment, index) => {
              const active = activeSegment === index;
              const proposals = readOnly ? [] : quoteEntriesForSegment(index);
              const flagged = proposals.length > 0 && Boolean(recordContext);
              const reviewOpen = !previewOnly && proposals.some((proposal) => openClaimIds.includes(proposal.id));
              const claimHighlighted = !previewOnly && claimIncludesSegment(activeClaim, index);
              const canPlay = !readOnly && Boolean(transcript.recording_url);
              const interactive = canPlay || flagged;
              const speaker = segment.speaker ? transcript.speakers[segment.speaker] || segment.speaker : null;
              const playFromRow = (event: MouseEvent<HTMLLIElement>) => { if (!isGuidanceInteraction(event.target)) playSegment(index); };
              const playFromKeyboard = (event: KeyboardEvent<HTMLLIElement>) => { if (event.target !== event.currentTarget || !["Enter", " "].includes(event.key)) return; event.preventDefault(); playSegment(index); };
              return <li data-transcript-segment data-proposed={flagged} key={`${segment.start}-${index}`} ref={active && !previewOnly ? activeSegmentElement : undefined} role={canPlay ? "button" : undefined} tabIndex={canPlay ? 0 : undefined} aria-label={canPlay ? `${active && isPlaying ? "Pause" : "Play"} segment at ${formatTime(segment.start)}` : undefined} onClick={canPlay ? playFromRow : undefined} onKeyDown={canPlay ? playFromKeyboard : undefined} className={`group/segment grid grid-cols-[minmax(0,max-content)_minmax(0,1fr)] items-start gap-x-3 rounded-xl px-2 py-1.5 text-sm leading-6 transition-[background-color,box-shadow] duration-200 ease-out ${interactive ? "transcript-segment-row" : ""} ${canPlay ? "cursor-grab active:cursor-grabbing focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-emerald-700" : ""} ${claimHighlighted ? "bg-[var(--accent-surface)] shadow-sm" : reviewOpen ? "bg-[var(--surface-inset)]" : active ? "bg-[var(--surface-active)]" : interactive ? "hover:bg-[var(--surface-inset)]" : ""}`}>
                <div className="inline-flex min-h-8 max-w-[45vw] items-baseline gap-2 px-2 py-[3px] text-sm font-semibold tabular-nums text-stone-700"><svg viewBox="0 0 16 16" fill="currentColor" className={`size-4 shrink-0 self-center text-emerald-800 transition-opacity duration-200 group-hover/segment:opacity-100 group-focus/segment:opacity-100 ${active ? "opacity-100" : "opacity-0"}`} aria-hidden="true">{active && isPlaying ? <><rect x="3" y="2" width="4" height="12" rx="1" /><rect x="9" y="2" width="4" height="12" rx="1" /></> : <path d="M3 2a.75.75 0 0 1 1.14-.64l9 5.25a1.6 1.6 0 0 1 0 2.78l-9 5.25A.75.75 0 0 1 3 14Z" />}</svg><time className="shrink-0">{formatTime(segment.start)}</time>{speaker && <span className="min-w-0 break-words text-left text-xs leading-6 font-normal text-stone-600">{speaker}:</span>}</div>
                <div className={flagged ? "-my-1.5 flex min-w-0 self-stretch break-words text-stone-800" : "min-w-0 break-words pt-1 text-stone-800"}>
                  {flagged ? <button type="button" data-no-segment-playback aria-expanded={reviewOpen} aria-controls={proposals.map((proposal) => `${transcriptId}-review-${proposal.id}`).join(" ")} title="Flagged passage — select to review guidance" onClick={(event) => { event.stopPropagation(); const ids = proposals.map((proposal) => proposal.id); setOpenClaimIds(ids); setActiveClaimId((current) => current && ids.includes(current) ? current : ids[0]); }} className="flex max-w-full cursor-grab items-start self-stretch rounded-sm pb-1.5 pt-2.5 text-left font-bold text-stone-800 transition-colors hover:text-emerald-800 active:cursor-grabbing focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"><span><span className="sr-only">Review flagged passage: </span>{segment.text.trim()}</span></button> : <span>{segment.text.trim()}</span>}
                </div>
              </li>;
            })}
          </ol>
  );

  return (
    <section className="w-full rounded-2xl border border-stone-200 bg-white p-5 shadow-sm [&>section:first-of-type]:mt-0" aria-label="Session materials">
      {playbackError && <p role="alert" className="mb-3 text-sm text-red-700">{playbackError}</p>}
      {showClinicalNote && <ClinicalNote sections={transcript.clinical_note} recordContext={recordContext} sessionId={sessionId} editable={!readOnly && Boolean(recordContext && sessionId)} initialStatus={initialClinicalNoteStatus} expanded={clinicalNoteExpanded} onExpandedChange={onClinicalNoteExpandedChange} />}
      {showTranscript && <CollapsibleContentPanel title="Transcript" summary={summary} preview="No transcript details available." previewContent={transcript.segments.length ? <div className="border-t border-stone-200 bg-white">{transcriptRows}</div> : undefined} expanded={expanded} onExpandedChange={next => { suppressPlaybackAutoExpand.current = !next && activeSegment >= 0; setExpanded(next); if (!next) { setOpenClaimIds([]); setActiveClaimId(null); } }} className="mt-5">
        <div className="flex h-[calc(100dvh-9rem)] max-h-[900px] min-h-64 flex-col border-t border-stone-200 bg-white">
          <TranscriptScrollReader revision={`${sessionId}-${transcript.segments.length}-${quotes.entries.map(entry => entry.id).join(",")}`}>
            {transcriptRows}
          </TranscriptScrollReader>
          {quotes.error && <p role="alert" className="px-4 pb-4 text-sm text-red-700">Suggested passages unavailable: {quotes.error}</p>}
          {!readOnly && transcript.recording_url ? <div className="shrink-0 border-t border-stone-200 bg-stone-100 px-4 py-3 text-stone-800" role="group" aria-label="Recording playback controls">
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" onClick={togglePlayback} className="grid size-8 shrink-0 cursor-grab place-items-center rounded-md border border-stone-300 text-stone-800 hover:bg-stone-200 active:cursor-grabbing focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--foreground)]" aria-label={isPlaying ? "Pause recording" : "Play recording"}>
                <svg viewBox="0 0 16 16" fill="currentColor" className="size-4" aria-hidden="true">{isPlaying ? <><rect x="3" y="2" width="4" height="12" rx="1" /><rect x="9" y="2" width="4" height="12" rx="1" /></> : <path d="M4 2v12l9-6Z" />}</svg>
              </button>
              <span className="w-10 shrink-0 text-xs tabular-nums text-stone-600">{formatTime(currentTime)}</span>
              <input type="range" min="0" max={duration || 0} step="0.1" value={Math.min(currentTime, duration || 0)} onChange={(event) => seek(event.target.value)} className="h-1 min-w-24 flex-1 cursor-grab accent-[var(--foreground)] active:cursor-grabbing" aria-label="Recording position" />
              <span className="w-10 shrink-0 text-right text-xs tabular-nums text-stone-600">{formatTime(duration)}</span>
              <label className="flex items-center gap-2 text-xs text-stone-600">
                <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="size-4" aria-hidden="true"><path d="M9 4 4 8H2v4h2l5 4V4Z" /><path d="M12 7a5 5 0 0 1 0 6m3-9a9 9 0 0 1 0 12" /></svg>
                <span className="sr-only">Volume</span>
                <input type="range" min="0" max="1" step="0.05" value={volume} onChange={(event) => changeVolume(event.target.value)} className="h-1 w-16 cursor-grab accent-[var(--foreground)] active:cursor-grabbing" aria-label="Volume" />
              </label>
            </div>
          </div> : null}
        </div>
      </CollapsibleContentPanel>}
      {expanded && recordContext ? openClaimEntries.map((entry, stackIndex) => <FloatingQuoteInspector
        key={entry.id}
        id={`${transcriptId}-review-${entry.id}`}
        entries={[entry]}
        recordContext={recordContext}
        onSaved={saveClaim}
        onClose={() => closeClaim(entry.id)}
        stackIndex={stackIndex}
        active={entry.id === activeClaimId}
        onActivate={() => setActiveClaimId(entry.id)}
      />) : null}
      {!readOnly && transcript.recording_url ? <audio ref={audio} className="sr-only" src={transcript.recording_url} onLoadedMetadata={(event) => setDuration(event.currentTarget.duration)} onTimeUpdate={(event) => { setCurrentTime(event.currentTarget.currentTime); setPlayingSegment(transcript.segments.findIndex(segment => event.currentTarget.currentTime >= segment.start && event.currentTarget.currentTime < segment.end)); onAudioTimeUpdate?.(event); }} onPlay={() => { setPlaying(true); onAudioPlay?.(); }} onPause={() => { setPlaying(false); onAudioPause?.(); }} onEnded={() => { setPlaying(false); setPlayingSegment(-1); onAudioEnded?.(); }} onError={() => setPlaybackError("Recording unavailable or sharing access has changed.")} /> : null}
    </section>
  );
}
