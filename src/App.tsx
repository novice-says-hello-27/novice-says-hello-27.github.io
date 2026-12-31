import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, RotateCcw, Share2, UserRoundPen, Volume2, VolumeX, X } from 'lucide-react';
import StarlightCanvas, { type ExperiencePhase } from './components/StarlightCanvas';
import { playStarTap, unlockAudio } from './audio/chimes';

const EASTER_EGG_THRESHOLD = 5;

function getInitialNameFromUrl(): string {
  if (typeof window === 'undefined') return '';
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('to') || params.get('name') || '';
  return raw.trim().slice(0, 32);
}

function isCreatorName(value: string): boolean {
  const normalized = value.trim().toLowerCase().replace(/\s+/g, '');
  return normalized === 'pradushan';
}

export default function App() {
  const [nameInput, setNameInput] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [phase, setPhase] = useState<ExperiencePhase>('prompt');
  const [playId, setPlayId] = useState(0);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [copied, setCopied] = useState(false);

  // Easter egg state
  const [starTapCount, setStarTapCount] = useState(0);
  const [yearTapCount, setYearTapCount] = useState(0);
  const [finaleActive, setFinaleActive] = useState(false);
  const [secretNoteOpen, setSecretNoteOpen] = useState(false);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const typedBufferRef = useRef('');
  const copyTimeoutRef = useRef<number | null>(null);

  const creatorMode = isCreatorName(recipientName);

  // Check if a personalized link (?to=Name or ?name=Name) was opened
  useEffect(() => {
    const preset = getInitialNameFromUrl();
    if (preset) {
      setNameInput(preset);
      setRecipientName(preset);
      setPhase('assembling');
      setPlayId((n) => n + 1);
    } else {
      // Gently focus input on desktop without jumping mobile keyboards unexpectedly
      if (window.innerWidth >= 768) {
        inputRef.current?.focus();
      }
    }
  }, []);

  // Hidden keyboard Easter egg: typing "2027" anywhere during the reveal triggers the finale
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && secretNoteOpen) {
        setSecretNoteOpen(false);
        return;
      }

      if (phase !== 'revealed') return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

      if (e.key.length === 1 && /\d/.test(e.key)) {
        typedBufferRef.current = (typedBufferRef.current + e.key).slice(-4);
        if (typedBufferRef.current === '2027') {
          typedBufferRef.current = '';
          setFinaleActive(true);
          setSecretNoteOpen(true);
          setStarTapCount(EASTER_EGG_THRESHOLD);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [phase, secretNoteOpen]);

  useEffect(() => {
    return () => {
      if (copyTimeoutRef.current) window.clearTimeout(copyTimeoutRef.current);
    };
  }, []);

  const triggerFinale = useCallback(() => {
    setFinaleActive(true);
    setSecretNoteOpen(true);
  }, []);

  const handleStarTap = useCallback(() => {
    setStarTapCount((prev) => {
      const next = Math.min(EASTER_EGG_THRESHOLD, prev + 1);
      if (next >= EASTER_EGG_THRESHOLD && prev < EASTER_EGG_THRESHOLD) {
        setTimeout(() => triggerFinale(), 160);
      } else if (finaleActive) {
        // Re-opening the secret note if they tap the bright North Star again
        setSecretNoteOpen(true);
      }
      return next;
    });
  }, [finaleActive, triggerFinale]);

  const handleYearTap = () => {
    unlockAudio();
    const next = yearTapCount + 1;
    setYearTapCount(next);
    playStarTap(soundEnabled, Math.min(next, 5));
    if (next >= EASTER_EGG_THRESHOLD) {
      setYearTapCount(0);
      setStarTapCount(EASTER_EGG_THRESHOLD);
      triggerFinale();
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = nameInput.trim();
    if (!cleaned) {
      inputRef.current?.focus();
      return;
    }

    unlockAudio();
    setRecipientName(cleaned);
    setPhase('assembling');
    setPlayId((n) => n + 1);
    setCopied(false);

    // Reflect in URL quietly so sharing or refreshing keeps the moment
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('to', cleaned);
      window.history.replaceState({}, '', url.toString());
    } catch {
      // Ignore if history API is restricted
    }
  };

  const handleRevealComplete = useCallback(() => {
    setPhase('revealed');
  }, []);

  const handleReplay = () => {
    unlockAudio();
    setPhase('assembling');
    setPlayId((n) => n + 1);
  };

  const handleChangeName = () => {
    setPhase('prompt');
    setCopied(false);
    setFinaleActive(false);
    setSecretNoteOpen(false);
    setYearTapCount(0);
    setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 60);
  };

  const handleCopyLink = async () => {
    const shareUrl = `${window.location.origin}${window.location.pathname}?to=${encodeURIComponent(
      recipientName
    )}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      if (copyTimeoutRef.current) window.clearTimeout(copyTimeoutRef.current);
      copyTimeoutRef.current = window.setTimeout(() => setCopied(false), 2600);
    } catch {
      // Fallback for older browsers / restricted clipboard contexts
      const temp = document.createElement('textarea');
      temp.value = shareUrl;
      temp.setAttribute('readonly', '');
      temp.style.position = 'fixed';
      temp.style.opacity = '0';
      document.body.appendChild(temp);
      temp.select();
      try {
        document.execCommand('copy');
        setCopied(true);
        if (copyTimeoutRef.current) window.clearTimeout(copyTimeoutRef.current);
        copyTimeoutRef.current = window.setTimeout(() => setCopied(false), 2600);
      } finally {
        document.body.removeChild(temp);
      }
    }
  };

  const toggleSound = () => {
    unlockAudio();
    setSoundEnabled((prev) => !prev);
  };

  return (
    <main className="relative h-full w-full overflow-hidden bg-[#05070e] text-[#f6efe2]">
      {/* Live 2D Starlight, Constellation Calligraphy & Fireworks Canvas */}
      <StarlightCanvas
        phase={phase}
        recipientName={recipientName}
        playId={playId}
        soundEnabled={soundEnabled}
        finaleActive={finaleActive}
        isCreatorEasterEgg={creatorMode}
        starTapCount={starTapCount}
        onStarTap={handleStarTap}
        onRevealComplete={handleRevealComplete}
      />

      {/* Minimal Top Bar: Quiet Date Mark + Sound Toggle */}
      <header className="pointer-events-none fixed inset-x-0 top-0 z-20 flex items-center justify-between px-6 py-5 sm:px-10 sm:py-7">
        <span className="font-display text-lg tracking-wide text-[#f6efe2]/80 whitespace-nowrap shrink-0">
          New Year 2027
        </span>

        <button
          type="button"
          onClick={toggleSound}
          aria-label={soundEnabled ? 'Mute sound effects' : 'Enable sound effects'}
          aria-pressed={soundEnabled}
          className="pointer-events-auto focus-gold inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-2 rounded-full px-3 text-xs tracking-wide text-[#f6efe2]/75 transition-colors hover:text-[#f5d08a] whitespace-nowrap shrink-0 cursor-pointer"
        >
          {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          <span className="hidden sm:inline">{soundEnabled ? 'Sound on' : 'Sound off'}</span>
        </button>
      </header>

      {/* Stage 1: Arrival Name Prompt */}
      {phase === 'prompt' && (
        <section
          aria-label="Enter your name for your 2027 greeting"
          className="pointer-events-none relative z-10 flex h-full w-full flex-col items-center justify-center px-6 text-center"
        >
          <div className="pointer-events-auto w-full max-w-md animate-fade-up">
            <p className="mb-4 text-xs tracking-[0.2em] text-[#c9b58c]">
              Wishes from Pradushan
            </p>

            <h1 className="font-display text-[clamp(2.6rem,7vw,4.35rem)] font-medium leading-[1.06] tracking-tight text-[#fff7e6] text-balance">
              What&rsquo;s your name?
            </h1>

            <p className="mt-4 text-sm leading-relaxed text-[#f6efe2]/65 sm:text-[15px]">
              Type it below to watch it come alive in starlight for 2027.
            </p>

            <form
              onSubmit={handleSubmit}
              className="mt-10 flex flex-col items-center gap-7"
              autoComplete="off"
            >
              <div className="relative w-full max-w-xs sm:max-w-sm">
                <label htmlFor="visitor-name" className="sr-only">
                  Your name
                </label>
                <input
                  ref={inputRef}
                  id="visitor-name"
                  type="text"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  maxLength={32}
                  placeholder="Enter your name"
                  enterKeyHint="go"
                  className="focus-gold w-full border-0 border-b border-[#f5d08a]/40 bg-transparent px-2 pb-3 text-center font-display text-3xl text-[#fff7e6] placeholder:text-[#f6efe2]/30 transition-colors focus:border-[#f5d08a] focus:outline-none sm:text-4xl"
                />
              </div>

              <button
                type="submit"
                disabled={!nameInput.trim()}
                className="focus-gold min-h-[46px] rounded-full bg-[#f5d08a] px-9 py-2.5 text-sm font-medium tracking-wide text-[#090c16] transition-all duration-200 hover:bg-[#ffe1a6] disabled:cursor-not-allowed disabled:opacity-35 cursor-pointer whitespace-nowrap shrink-0"
              >
                Continue
              </button>
            </form>
          </div>
        </section>
      )}

      {/* Stage 3: Revealed New Year 2027 Wishes Framing the Canvas Name */}
      {phase === 'revealed' && (
        <section
          aria-live="polite"
          className="pointer-events-none fixed inset-0 z-10 flex flex-col items-center justify-between px-6 pb-8 pt-24 sm:pb-12 sm:pt-28"
        >
          {/* Upper Greeting positioned gracefully above the particle name */}
          <div className="animate-fade-up text-center" style={{ marginTop: 'clamp(1rem, 8vh, 4.5rem)' }}>
            <h1 className="font-display text-[clamp(1.75rem,4.2vw,2.85rem)] font-normal italic tracking-wide text-[#f6efe2]/92 text-balance">
              Happy New Year,
            </h1>
            <span className="sr-only">{recipientName}</span>
          </div>

          {/* Lower Year, Personal Wish & Pradushan Signature below the particle name */}
          <div className="flex w-full max-w-xl flex-col items-center text-center">
            <button
              type="button"
              onClick={handleYearTap}
              aria-label="2027"
              className="focus-gold pointer-events-auto animate-fade-up-delayed cursor-pointer select-none rounded-md bg-transparent px-4 py-1 font-display text-[clamp(2.85rem,7.2vw,4.75rem)] font-semibold leading-none tracking-[0.08em] text-[#f5d08a] tabular-nums transition-transform duration-200 hover:scale-[1.04] active:scale-[0.98]"
            >
              2027
            </button>

            <p className="animate-fade-up-delayed mt-3 max-w-md text-sm leading-relaxed text-[#f6efe2]/78 sm:text-[15px]">
              {creatorMode
                ? 'Wishing yourself a Happy New Year? Bold move. Here’s to building something unforgettable in 2027.'
                : finaleActive
                  ? 'The midnight sky is all yours tonight — tap anywhere to keep the celebration glowing.'
                  : 'Wishing you quiet mornings, bold beginnings, and moments worth remembering all year long.'}
            </p>

            <div className="animate-fade-up-slow mt-5 flex w-full max-w-[220px] flex-col items-center gap-3">
              <div className="gold-rule w-full" aria-hidden="true" />
              <p className="text-xs tracking-[0.16em] text-[#c9b58c]">
                With warm wishes, Pradushan
              </p>
            </div>

            {/* Minimal, Single-Line Interactive Actions */}
            <nav
              aria-label="Greeting actions"
              className="pointer-events-auto animate-fade-up-slow mt-7 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs text-[#f6efe2]/70"
            >
              <button
                type="button"
                onClick={handleReplay}
                className="focus-gold inline-flex min-h-[44px] items-center gap-1.5 transition-colors hover:text-[#f5d08a] cursor-pointer whitespace-nowrap shrink-0"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Replay</span>
              </button>

              <span aria-hidden="true" className="text-[#f6efe2]/25">
                ·
              </span>

              <button
                type="button"
                onClick={handleChangeName}
                className="focus-gold inline-flex min-h-[44px] items-center gap-1.5 transition-colors hover:text-[#f5d08a] cursor-pointer whitespace-nowrap shrink-0"
              >
                <UserRoundPen className="h-3.5 w-3.5" />
                <span>New name</span>
              </button>

              <span aria-hidden="true" className="text-[#f6efe2]/25">
                ·
              </span>

              <button
                type="button"
                onClick={handleCopyLink}
                className="focus-gold inline-flex min-h-[44px] items-center gap-1.5 transition-colors hover:text-[#f5d08a] cursor-pointer whitespace-nowrap shrink-0"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[#f5d08a]" />
                    <span className="text-[#f5d08a]">Link copied</span>
                  </>
                ) : (
                  <>
                    <Share2 className="h-3.5 w-3.5" />
                    <span>Share link</span>
                  </>
                )}
              </button>
            </nav>
          </div>
        </section>
      )}

      {/* Subtle Whisper Hint During Reveal */}
      {phase === 'revealed' && !finaleActive && (
        <p
          aria-hidden="true"
          className="pointer-events-none fixed bottom-3 inset-x-0 z-10 text-center text-[11px] tracking-wide text-[#f6efe2]/35 animate-fade-up-slow"
        >
          Tap the sky for fireworks · Look for the bright star
        </p>
      )}

      {/* Hidden Easter Egg Modal: Secret Note from Pradushan */}
      {secretNoteOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="secret-note-title"
          data-interactive="true"
          className="fixed inset-0 z-30 flex items-center justify-center bg-[#04060d]/82 px-6 animate-fade-in"
          onClick={() => setSecretNoteOpen(false)}
        >
          <div
            data-interactive="true"
            className="relative w-full max-w-md rounded-2xl border border-[#f5d08a]/25 bg-[#0a0f1e]/92 px-8 py-9 text-center shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setSecretNoteOpen(false)}
              aria-label="Close secret note"
              className="focus-gold absolute right-3 top-3 inline-flex h-11 w-11 items-center justify-center rounded-full text-[#f6efe2]/55 transition-colors hover:text-[#f5d08a] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>

            <p className="text-xs tracking-[0.2em] text-[#f5d08a]/85">
              Hidden note unlocked
            </p>

            <h2
              id="secret-note-title"
              className="mt-3 font-display text-3xl font-medium text-[#fff7e6] sm:text-4xl text-balance"
            >
              For your 2027
            </h2>

            <div className="gold-rule mx-auto my-5 w-24" aria-hidden="true" />

            <p className="text-sm leading-relaxed text-[#f6efe2]/82 sm:text-[15px]">
              You found the secret star. Whatever this past year held, I hope 2027
              surprises you with peace you didn&rsquo;t expect, laughter that lasts too
              late, and the courage to chase the things you keep thinking about.
            </p>

            <p className="mt-5 font-display text-xl italic text-[#f5d08a]">
              &mdash; Pradushan
            </p>

            <button
              type="button"
              onClick={() => setSecretNoteOpen(false)}
              className="focus-gold mt-7 min-h-[44px] rounded-full bg-[#f5d08a] px-7 py-2 text-sm font-medium text-[#090c16] transition-colors hover:bg-[#ffe1a6] cursor-pointer whitespace-nowrap shrink-0"
            >
              Back to the fireworks
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
