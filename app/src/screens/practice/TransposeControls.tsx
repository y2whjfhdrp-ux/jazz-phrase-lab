// 移調の操作（Phase 3設計§4.2〜4.5、T2）。練習タブの右パネル（iPadは楽譜の下）に置く。
// - 基準キー：表示と変更（score.setReferenceKey。ふつうの編集として保存・同期・Undo）
// - 一時移調：移調先キー（基準キーと同じ長短）か半音（−11〜＋11）、オクターブ。正本は変えず、練習タブの楽譜と再生だけが移る
//   設定は練習タブの状態（practice/session.ts、P2）に渡し、端末にフレーズごとに覚える。移調した楽譜は setView で渡す
// - 一時の綴り直し：楽譜で音をタップ → 候補。その場だけ（覚えない。移調を変えると消える）
// - 上書き（score.transpose、Undoできる）・別名保存（新しいフレーズ）：確認してから
// - Phase 5 O1：オクターブの手動｜自動。自動は設定の音域（端末に1つ）に収まるオクターブを選ぶ（practice/transpose-view.ts）。
//   上書き・別名保存は、自動で選ばれたオクターブで書く
import { useEffect, useMemo, useState } from 'react';
import { useStore } from 'zustand';
import type { KeyName, Pitch, Score } from '../../core/model/score';
import { referenceKeyOf } from '../../core/transpose';
import { go, hrefOf } from '../../library/route';
import { recordTranspose } from '../../perf';
import { hasMastery } from '../../practice/mastery';
import { practiceSession, usePracticeSession } from '../../practice/session';
import {
  copyTitle,
  isIdentity,
  keyLabel,
  keyValue,
  NO_TRANSPOSE,
  noticeText,
  OCTAVE_RANGE,
  overwriteCommand,
  respellChoices,
  saveTransposedCopy,
  SEMITONE_RANGE,
  targetKeys,
  transposeView,
  withRespell,
  type Respell,
} from '../../practice/transpose-view';
import { loadRange, octaveModeOf, type OctaveMode, type TransposeSetting } from '../../practice/settings';
import { midiName } from '../../core/transpose/range';
import { pitchName } from '../selection-info';
import type { PracticeSlotProps } from './slots';
import './transpose.css';
import { Icon } from '../../ui/Icon';

/** 基準キーに選べるもの（長調15・短調15） */
const REF_KEYS: KeyName[] = [...targetKeys('major'), ...targetKeys('minor')];
const parseKey = (v: string): KeyName | null => REF_KEYS.find((k) => keyValue(k) === v) ?? null;
const signed = (n: number) => (n > 0 ? `＋${n}` : n < 0 ? `−${-n}` : '0');

type Confirm = { kind: 'overwrite' } | { kind: 'copy'; title: string; mastery: 'keep' | 'reset' } | null;

export function TransposeControls({ editor, phrases }: PracticeSlotProps) {
  const phrase = useStore(editor, (s) => s.phrase);
  const readOnly = useStore(editor, (s) => s.readOnly);
  const setting = usePracticeSession((s) => s.settings.transpose);
  const picked = usePracticeSession((s) => s.picked);
  const sessionId = usePracticeSession((s) => s.phraseId);
  const [respell, setRespell] = useState<Respell[]>([]);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [note, setNote] = useState<{ text: string; undo?: boolean; open?: string } | null>(null);

  const score = phrase && sessionId === phrase.id ? phrase.score : null;
  // 音域は設定画面で変える。練習タブを開くたびに読み直す
  const [range] = useState(() => loadRange());
  const view = useMemo(() => (score ? transposeView(score, setting, respell, range) : null), [score, setting, respell, range]);

  // 練習タブの楽譜と再生に渡す（元のままなら null＝正本）
  useEffect(() => {
    if (!view) return;
    practiceSession.getState().setView(view.ok ? view.score : null);
  }, [view]);
  // 別のフレーズになったら、その場の手直しと確認を捨てる
  useEffect(() => {
    setRespell([]);
    setConfirm(null);
    setNote(null);
  }, [phrase?.id]);

  if (!score || !view) return null;
  const ref = referenceKeyOf(score);
  const mode = octaveModeOf(setting);
  /** オクターブの決め方は、キー・半音を変えても、元のキーに戻しても残す */
  const keepMode = (t: TransposeSetting): TransposeSetting => (setting.octaveMode ? { ...t, octaveMode: setting.octaveMode } : t);
  /** 使っているオクターブ（自動のときは選ばれたもの） */
  const octave = view.ok ? view.octave : setting.octave;

  /** 一時移調を変える（手直しは消える。移調が変わると綴りの前提が変わるため） */
  const change = (t: TransposeSetting) => {
    const since = performance.now();
    setRespell([]);
    setConfirm(null);
    setNote(null);
    practiceSession.getState().setSettings({ transpose: t });
    recordTranspose(since);
  };
  const chooseKey = (v: string) => {
    const k = targetKeys(ref.key.mode).find((x) => keyValue(x) === v);
    if (k) change(keepMode({ key: k, semitones: 0, octave: setting.octave }));
  };
  const stepSemitones = (d: number) => {
    // キーで選んでいたら、そのキーまでの半音数から数え直す
    const cur = setting.key ? (view.ok ? view.interval.semitones : 0) : setting.semitones;
    const next = Math.max(SEMITONE_RANGE.min, Math.min(SEMITONE_RANGE.max, cur + d));
    change(keepMode({ key: null, semitones: next, octave: setting.octave }));
  };
  const stepOctave = (d: number) => {
    const next = Math.max(OCTAVE_RANGE.min, Math.min(OCTAVE_RANGE.max, setting.octave + d));
    change({ ...setting, octave: next });
  };
  const chooseMode = (m: OctaveMode) => {
    if (m !== mode) change({ ...setting, octaveMode: m });
  };
  const setRef = (v: string) => {
    editor.getState().run({ type: 'score.setReferenceKey', key: v === '' ? null : parseKey(v) });
  };

  // 選んだ音（一時の楽譜の上の綴り）
  const shown: Score = (view.ok && view.score) || score;
  const pickedNote = picked ? findPitch(shown, picked) : null;
  const doRespell = (p: Pitch) => {
    if (!picked) return;
    setRespell((r) => withRespell(r, { id: picked, pitch: p }));
    setNote(null);
  };

  const overwrite = () => {
    setConfirm(null);
    const ok = editor.getState().run(overwriteCommand(score, setting, respell, octave));
    if (!ok) return; // 断った理由は editor の message に出る
    setRespell([]);
    practiceSession.getState().setSettings({ transpose: keepMode(NO_TRANSPOSE) });
    practiceSession.getState().setView(null);
    setNote({ text: `楽譜を ${view.ok ? keyLabel(view.key) : ''} に書き換えました（保存・同期されます）`, undo: true });
  };
  const undo = () => {
    editor.getState().undo();
    setNote({ text: '上書きを元に戻しました' });
  };
  const saveCopy = async (title: string, mastery: 'keep' | 'reset') => {
    if (!phrase || !view.ok) return;
    setConfirm(null);
    try {
      const made = await saveTransposedCopy(phrases, phrase, view.score ?? score, title, { mastery });
      setNote({ text: `「${made.title}」を作りました（同期されます）`, open: made.id });
    } catch (e) {
      setNote({ text: `別名で保存できませんでした：${(e as Error).message}` });
    }
  };

  const moved = !isIdentity({ ...setting, octave }) || respell.length > 0;
  const keyChoices = targetKeys(ref.key.mode);
  const currentKey = view.ok ? keyValue(view.key) : '';

  return (
    <section className="practice-slot transpose" aria-labelledby="practice-transpose" data-testid="practice-transpose">
      <h2 id="practice-transpose">移調</h2>

      <label className="row">
        基準キー
        <select data-testid="ref-key" value={score.referenceKey ? keyValue(score.referenceKey) : ''} disabled={readOnly} onChange={(e) => setRef(e.target.value)}>
          <option value="">{keyLabel(referenceKeyOf({ ...score, referenceKey: null }).key)}（調号から）</option>
          {REF_KEYS.map((k) => (
            <option key={keyValue(k)} value={keyValue(k)}>
              {keyLabel(k)}
            </option>
          ))}
        </select>
      </label>

      <label className="row">
        移調先
        <select data-testid="transpose-key" value={currentKey} onChange={(e) => chooseKey(e.target.value)}>
          {!keyChoices.some((k) => keyValue(k) === currentKey) && <option value={currentKey}>{view.ok ? keyLabel(view.key) : '—'}</option>}
          {keyChoices.map((k) => (
            <option key={keyValue(k)} value={keyValue(k)}>
              {keyLabel(k)}
              {keyValue(k) === keyValue(ref.key) ? '（元）' : ''}
            </option>
          ))}
        </select>
      </label>

      <div className="row" role="group" aria-label="半音">
        <span>半音</span>
        <button type="button" data-testid="semi-down" aria-label="半音下げる" onClick={() => stepSemitones(-1)}>
          <Icon name="down" />
        </button>
        <output data-testid="semitones">{signed(view.ok ? view.interval.semitones : setting.semitones)}</output>
        <button type="button" data-testid="semi-up" aria-label="半音上げる" onClick={() => stepSemitones(1)}>
          <Icon name="up" />
        </button>
      </div>

      <div className="row" role="group" aria-label="オクターブ">
        <span>オクターブ</span>
        <span className="practice-row" role="radiogroup" aria-label="オクターブの決め方">
          <button type="button" role="radio" aria-checked={mode === 'manual'} data-testid="octave-manual" onClick={() => chooseMode('manual')}>
            手動
          </button>
          <button type="button" role="radio" aria-checked={mode === 'auto'} data-testid="octave-auto" onClick={() => chooseMode('auto')}>
            自動
          </button>
        </span>
        {mode === 'manual' ? (
          <>
            <button type="button" data-testid="octave-down" aria-label="オクターブ下げる" disabled={setting.octave <= OCTAVE_RANGE.min} onClick={() => stepOctave(-1)}>
              <Icon name="down" />
            </button>
            <output data-testid="octave">{signed(setting.octave)}</output>
            <button type="button" data-testid="octave-up" aria-label="オクターブ上げる" disabled={setting.octave >= OCTAVE_RANGE.max} onClick={() => stepOctave(1)}>
              <Icon name="up" />
            </button>
          </>
        ) : (
          <output data-testid="octave" aria-label="自動で選んだオクターブ">
            {signed(octave)}
          </output>
        )}
      </div>
      {mode === 'auto' && (
        <p className="hint" data-testid="octave-range">
          音域 {midiName(range.low)}〜{midiName(range.high)} に収まる高さを選びます（
          <a href={hrefOf({ name: 'settings' })}>設定</a>で変えられます）
        </p>
      )}

      <button type="button" data-testid="transpose-reset" disabled={!moved} onClick={() => change(keepMode(NO_TRANSPOSE))}>
        元のキー
      </button>

      {!view.ok && (
        <p className="notice error" role="alert" data-testid="transpose-error">
          {view.message}
        </p>
      )}
      {view.ok && view.notices.length > 0 && (
        <ul className="notices" data-testid="transpose-notices">
          {view.notices.map((n, i) => (
            <li key={i}>{noticeText(n, view.auto)}</li>
          ))}
        </ul>
      )}

      <div className="respell" data-testid="respell">
        {pickedNote ? (
          <>
            <span>
              {pitchName(pickedNote)} の綴り直し（この場だけ）：
            </span>
            {respellChoices(pickedNote).map((p) => (
              <button type="button" key={pitchName(p)} data-testid="respell-choice" onClick={() => doRespell(p)}>
                {pitchName(p)}
              </button>
            ))}
          </>
        ) : (
          <span className="hint">綴りを直すときは、楽譜の音をタップします</span>
        )}
      </div>

      <div className="row actions">
        <button type="button" data-testid="transpose-overwrite" disabled={!moved || !view.ok || readOnly} onClick={() => setConfirm({ kind: 'overwrite' })}>
          上書き
        </button>
        <button
          type="button"
          data-testid="transpose-copy"
          disabled={!moved || !view.ok || readOnly}
          onClick={() => view.ok && phrase && setConfirm({ kind: 'copy', title: copyTitle(phrase.title, view.key), mastery: 'keep' })}
        >
          別名保存
        </button>
        {/* Phase 5 D1：移調した楽譜のPDF（バンドで渡す用）。練習タブの今の楽譜（view）を印刷用ページで使う */}
        <button
          type="button"
          data-testid="transpose-pdf"
          disabled={!moved || !view.ok || !phrase}
          onClick={() => phrase && go({ name: 'print', ids: [phrase.id], opts: { view: 'practice', from: hrefOf({ name: 'practice', id: phrase.id }) } })}
        >
          <Icon name="pdf" />
          移調した楽譜でPDF
        </button>
      </div>

      {confirm?.kind === 'overwrite' && view.ok && (
        <div className="confirm" role="dialog" aria-label="上書きの確認" data-testid="confirm-overwrite">
          <p>
            楽譜そのものを {keyLabel(ref.key)} から {keyLabel(view.key)}
            {octave ? `（オクターブ${signed(octave)}）` : ''} に書き換えます。編集タブの「元に戻す」でも戻せます。
          </p>
          <button type="button" data-testid="confirm-yes" onClick={overwrite}>
            上書きする
          </button>
          <button type="button" onClick={() => setConfirm(null)}>
            やめる
          </button>
        </div>
      )}
      {confirm?.kind === 'copy' && (
        <form
          className="confirm"
          aria-label="別名保存"
          data-testid="confirm-copy"
          onSubmit={(e) => {
            e.preventDefault();
            void saveCopy(confirm.title, confirm.mastery);
          }}
        >
          <label>
            新しいフレーズの名前
            <input data-testid="copy-title" value={confirm.title} onChange={(e) => setConfirm({ ...confirm, title: e.target.value })} />
          </label>
          {/* Phase 5 M1：習熟度が付いているときだけ、引き継ぐか初期化するかを選ぶ（FR-TR-03、AT-36。初期は引き継ぐ：判断点2） */}
          {hasMastery(phrase?.meta.mastery) && (
            <span className="practice-row" role="radiogroup" aria-label="習熟度" data-testid="copy-mastery">
              <span>習熟度</span>
              <button type="button" role="radio" aria-checked={confirm.mastery === 'keep'} data-testid="copy-mastery-keep" onClick={() => setConfirm({ ...confirm, mastery: 'keep' })}>
                引き継ぐ
              </button>
              <button type="button" role="radio" aria-checked={confirm.mastery === 'reset'} data-testid="copy-mastery-reset" onClick={() => setConfirm({ ...confirm, mastery: 'reset' })}>
                初期化する
              </button>
            </span>
          )}
          <button type="submit" data-testid="confirm-yes">
            保存する
          </button>
          <button type="button" onClick={() => setConfirm(null)}>
            やめる
          </button>
        </form>
      )}

      {note && (
        <p className="notice" role="status" data-testid="transpose-note">
          {note.text}
          {note.undo && (
            <button type="button" data-testid="transpose-undo" onClick={undo}>
              元に戻す
            </button>
          )}
          {note.open && (
            <a href={hrefOf({ name: 'practice', id: note.open })} data-testid="open-copy">
              開く
            </a>
          )}
        </p>
      )}
    </section>
  );
}

/** 楽譜の中の音（前打音も）の高さ */
function findPitch(s: Score, id: string): Pitch | null {
  for (const e of s.events) {
    if (e.id === id) return e.pitch ?? null;
    for (const g of e.graces ?? []) if (g.id === id) return g.pitch;
  }
  return null;
}
