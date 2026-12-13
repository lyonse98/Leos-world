// Rider preset UI (Dec 13, 2026, W0): the compose-screen chip
// row and the preset editor. One tap on an existing screen — the
// chip drives the audience select, which stays visible as the
// override (◆1). Presets are declared data about a car, stored
// on-device only (core/riderPresets owns the fences).

import { useState } from 'react';
import { Trash2, X } from 'lucide-react';
import { STORY_TOPICS } from './core/profile';
import {
  RIDER_PRESET_CAP,
  RIDER_TONES,
  audienceForOccupants,
  deleteRiderPreset,
  setDefaultRiderPreset,
  upsertRiderPreset,
  type RiderFamiliarity,
  type RiderLengthAppetite,
  type RiderOccupants,
  type RiderPreset,
  type RiderPresetState,
  type RiderStopAppetite,
} from './core/riderPresets';

const chipBase = 'rounded-full px-3.5 py-2 text-sm font-semibold transition active:scale-[0.98]';
const chipOn = 'bg-ink text-cream shadow-md shadow-ink/20';
const chipOff = 'bg-white/80 text-ink shadow-sm shadow-ink/5 hover:bg-white';

export function RiderChips({
  state,
  selectedId,
  disabled,
  onSelect,
  onCustom,
}: {
  state: RiderPresetState;
  selectedId: string;
  disabled: boolean;
  onSelect: (preset: RiderPreset) => void;
  onCustom: () => void;
}) {
  if (disabled) {
    return (
      <p className="mt-3 text-xs font-semibold text-inksoft">
        Rider presets are paused with your profile.
      </p>
    );
  }
  return (
    <div className="mt-3">
      <p className="text-sm font-bold text-ink">Who&rsquo;s riding?</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {state.presets.map(preset => (
          <button
            key={preset.id}
            type="button"
            aria-pressed={preset.id === selectedId}
            onClick={() => onSelect(preset)}
            className={`${chipBase} ${preset.id === selectedId ? chipOn : chipOff}`}
          >
            {preset.label}
          </button>
        ))}
        <button type="button" onClick={onCustom} className={`${chipBase} ${chipOff} underline underline-offset-2`}>
          Custom…
        </button>
      </div>
    </div>
  );
}

const OCCUPANT_LABELS: Record<RiderOccupants, string> = {
  solo: 'Just me',
  spouse: 'Spouse / partner',
  family: 'Family',
  guests: 'Guests',
  kids: 'Kids in back',
};
const FAMILIARITY_LABELS: Record<RiderFamiliarity, string> = {
  local: 'Locals',
  visitor: 'Visitors',
  mixed: 'Mixed',
};
const LENGTH_LABELS: Record<RiderLengthAppetite, string> = {
  short: 'Short stories',
  standard: 'Standard',
  deep: 'Deep / long',
};
const STOP_LABELS: Record<RiderStopAppetite, string> = {
  none: 'No stops',
  'if-great': 'Stop if great',
  'love-stops': 'Love stops',
};

function ChoiceRow<T extends string>({
  label,
  options,
  labels,
  value,
  onChange,
}: {
  label: string;
  options: readonly T[];
  labels: Record<T, string>;
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="mt-4">
      <p className="text-sm font-bold text-ink">{label}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {options.map(opt => (
          <button
            key={opt}
            type="button"
            aria-pressed={opt === value}
            onClick={() => onChange(opt)}
            className={`${chipBase} ${opt === value ? chipOn : chipOff}`}
          >
            {labels[opt]}
          </button>
        ))}
      </div>
    </div>
  );
}

export function RiderPresetEditor({
  state,
  onState,
  onClose,
}: {
  state: RiderPresetState;
  onState: (state: RiderPresetState) => void;
  onClose: () => void;
}) {
  const [editingId, setEditingId] = useState<string>(state.defaultPresetId);
  const editing = state.presets.find(p => p.id === editingId) ?? state.presets[0];
  const [draft, setDraft] = useState<RiderPreset>({ ...editing, interests: [...editing.interests] });

  const startEdit = (preset: RiderPreset) => {
    setEditingId(preset.id);
    setDraft({ ...preset, interests: [...preset.interests] });
  };
  const save = () => {
    const next = upsertRiderPreset({
      ...draft,
      label: draft.label.trim() || editing.label,
      audience: audienceForOccupants(draft.occupants),
    });
    onState(next);
    onClose();
  };
  const addNew = () => {
    if (state.presets.length >= RIDER_PRESET_CAP) return;
    const preset: RiderPreset = {
      id: `rider-${Date.now().toString(36)}`,
      label: 'New riders',
      occupants: 'guests',
      familiarity: 'mixed',
      interests: [],
      lengthAppetite: 'standard',
      toneLean: null,
      timeBudgetMin: null,
      stopAppetite: 'if-great',
      audience: 'standard',
    };
    const next = upsertRiderPreset(preset);
    onState(next);
    startEdit(preset);
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-cream text-ink">
      <main className="safe-top safe-bottom mx-auto w-full max-w-xl px-6 py-8">
        <div className="flex items-center justify-between">
          <h2 className="text-2xl font-black">Who&rsquo;s riding?</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close rider presets"
            className="rounded-full bg-cream2 p-2 text-ink transition hover:bg-sage/25"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-inksoft">
          A preset is who&rsquo;s in the car for a route — it shapes the audience, story length,
          and picks. It lives only on this phone.
        </p>

        <div className="mt-4 flex flex-wrap gap-2">
          {state.presets.map(preset => (
            <button
              key={preset.id}
              type="button"
              aria-pressed={preset.id === editingId}
              onClick={() => startEdit(preset)}
              className={`${chipBase} ${preset.id === editingId ? chipOn : chipOff}`}
            >
              {preset.label}
              {preset.id === state.defaultPresetId ? ' · default' : ''}
            </button>
          ))}
          {state.presets.length < RIDER_PRESET_CAP && (
            <button type="button" onClick={addNew} className={`${chipBase} ${chipOff}`}>
              + Add
            </button>
          )}
        </div>

        <label className="mt-5 block text-sm font-bold text-ink" htmlFor="rider-label">
          Name
        </label>
        <input
          id="rider-label"
          value={draft.label}
          maxLength={48}
          onChange={e => setDraft(d => ({ ...d, label: e.target.value }))}
          className="mt-2 w-full rounded-full border-2 border-sage/30 bg-white px-5 py-3 text-base text-ink focus:border-sagedeep focus:outline-none"
        />

        <ChoiceRow
          label="Who's in the car"
          options={Object.keys(OCCUPANT_LABELS) as RiderOccupants[]}
          labels={OCCUPANT_LABELS}
          value={draft.occupants}
          onChange={occupants => setDraft(d => ({ ...d, occupants }))}
        />
        <ChoiceRow
          label="How well do they know San Diego?"
          options={Object.keys(FAMILIARITY_LABELS) as RiderFamiliarity[]}
          labels={FAMILIARITY_LABELS}
          value={draft.familiarity}
          onChange={familiarity => setDraft(d => ({ ...d, familiarity }))}
        />
        <ChoiceRow
          label="Story length"
          options={Object.keys(LENGTH_LABELS) as RiderLengthAppetite[]}
          labels={LENGTH_LABELS}
          value={draft.lengthAppetite}
          onChange={lengthAppetite => setDraft(d => ({ ...d, lengthAppetite }))}
        />
        <ChoiceRow
          label="Stops"
          options={Object.keys(STOP_LABELS) as RiderStopAppetite[]}
          labels={STOP_LABELS}
          value={draft.stopAppetite}
          onChange={stopAppetite => setDraft(d => ({ ...d, stopAppetite }))}
        />

        <p className="mt-4 text-sm font-bold text-ink">Interests</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {STORY_TOPICS.map(topic => {
            const on = draft.interests.includes(topic);
            return (
              <button
                key={topic}
                type="button"
                aria-pressed={on}
                onClick={() =>
                  setDraft(d => ({
                    ...d,
                    interests: on ? d.interests.filter(t => t !== topic) : [...d.interests, topic],
                  }))
                }
                className={`${chipBase} ${on ? chipOn : chipOff}`}
              >
                {topic}
              </button>
            );
          })}
        </div>

        <p className="mt-4 text-sm font-bold text-ink">Tone lean</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <button
            type="button"
            aria-pressed={draft.toneLean === null}
            onClick={() => setDraft(d => ({ ...d, toneLean: null }))}
            className={`${chipBase} ${draft.toneLean === null ? chipOn : chipOff}`}
          >
            No lean
          </button>
          {RIDER_TONES.map(tone => (
            <button
              key={tone}
              type="button"
              aria-pressed={draft.toneLean === tone}
              onClick={() => setDraft(d => ({ ...d, toneLean: tone }))}
              className={`${chipBase} ${draft.toneLean === tone ? chipOn : chipOff}`}
            >
              {tone}
            </button>
          ))}
        </div>

        <label className="mt-4 block text-sm font-bold text-ink" htmlFor="rider-time">
          Time budget (minutes, optional)
        </label>
        <input
          id="rider-time"
          type="number"
          min={5}
          max={600}
          value={draft.timeBudgetMin ?? ''}
          onChange={e =>
            setDraft(d => ({
              ...d,
              timeBudgetMin: e.target.value ? Math.max(5, Math.min(600, Number(e.target.value))) : null,
            }))
          }
          placeholder="No cap"
          className="mt-2 w-full rounded-full border-2 border-sage/30 bg-white px-5 py-3 text-base text-ink placeholder:text-inksoft/50 focus:border-sagedeep focus:outline-none"
        />

        <button
          type="button"
          onClick={save}
          className="mt-6 w-full rounded-full bg-ink px-4 py-3.5 text-sm font-bold text-cream shadow-lg shadow-ink/20 transition hover:bg-sagedeep"
        >
          Save preset
        </button>
        <div className="mt-3 flex gap-3">
          <button
            type="button"
            onClick={() => onState(setDefaultRiderPreset(editing.id))}
            className="flex-1 rounded-full bg-cream2 px-4 py-3 text-sm font-bold text-ink transition hover:bg-sage/25"
          >
            Make default
          </button>
          {state.presets.length > 1 && (
            <button
              type="button"
              onClick={() => {
                const next = deleteRiderPreset(editing.id);
                onState(next);
                startEdit(next.presets[0]);
              }}
              className="flex flex-1 items-center justify-center gap-2 rounded-full bg-cream2 px-4 py-3 text-sm font-bold text-red-800 transition hover:bg-sage/25"
            >
              <Trash2 className="h-4 w-4" /> Delete
            </button>
          )}
        </div>
      </main>
    </div>
  );
}
