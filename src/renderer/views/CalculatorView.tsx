import type { JSX } from "preact";
import { useMemo, useRef, useState } from "preact/hooks";
import type { AppSpec } from "../../spec";
import type {
  AppRecord,
  CalculatorLineItem,
  FieldValue,
  SettingValue,
  SpecSetting,
} from "../types";
import {
  formatMoney,
  formatMoneyPaise,
  formatQuantity,
  formatShortDate,
  fromPaise,
  localDateKey,
  parseDecimalInput,
} from "../format";
import { UiIcon } from "../icons";
import { getStrings } from "../strings";
import { calculateBill, computeTotals } from "../totals";
import { EntrySheet, type EntrySheetResult } from "../components/EntrySheet";
import { HeroHeader } from "../components/HeroHeader";

interface CalculatorViewProps {
  spec: AppSpec;
  records: AppRecord[];
  ratePrices: Record<string, number>;
  effSettings: Record<string, SettingValue>;
  onSaveRatePrice: (rateId: string, price: number) => Promise<boolean>;
  onSaveBill: (
    values: Record<string, FieldValue>,
    billItems: CalculatorLineItem[],
  ) => Promise<boolean>;
  onDeleteRecord: (record: AppRecord) => void;
  onSaveSetting: (settingId: string, value: SettingValue) => Promise<boolean>;
  onEditSetting: (setting: SpecSetting) => void;
  micSlot?: JSX.Element;
  embedded?: boolean;
}

export function CalculatorView({
  spec,
  records,
  ratePrices,
  effSettings,
  onSaveRatePrice,
  onSaveBill,
  onDeleteRecord,
  onSaveSetting,
  onEditSetting,
  micSlot,
  embedded = false,
}: CalculatorViewProps) {
  const strings = getStrings(spec.lang);
  const rates = spec.calculator!.rates;
  const now = new Date();

  const [rawQty, setRawQty] = useState<Record<string, string>>({});
  const [pricePrompt, setPricePrompt] = useState<{
    rateId: string;
    label: string;
    unit: string;
    initialPrice: string;
    pendingDelta?: number;
  } | null>(null);
  const [priceDraft, setPriceDraft] = useState("");
  const [priceError, setPriceError] = useState<string | null>(null);
  const [showBills, setShowBills] = useState(false);
  const [extraSheetOpen, setExtraSheetOpen] = useState(false);
  const firstInputRef = useRef<HTMLInputElement | null>(null);

  const quantities = useMemo(() => {
    const out: Record<string, number> = {};
    for (const r of rates) {
      const parsed = parseDecimalInput(rawQty[r.id] ?? "");
      if (parsed !== null && parsed > 0) {
        out[r.id] = parsed;
      }
    }
    return out;
  }, [rates, rawQty]);

  const bill = useMemo(
    () => calculateBill(rates, quantities, ratePrices),
    [rates, quantities, ratePrices],
  );

  const totals = useMemo(
    () => computeTotals(spec, records, now, effSettings),
    [spec, records, effSettings],
  );

  const getEffectivePrice = (rateId: string, specPrice: number | null): number | null => {
    if (Object.hasOwn(ratePrices, rateId)) {
      return ratePrices[rateId]!;
    }
    return specPrice;
  };

  const openPriceSheet = (
    rate: (typeof rates)[number],
    pendingDelta?: number,
  ) => {
    const current = getEffectivePrice(rate.id, rate.price);
    const initial = current !== null ? String(current) : "";
    setPricePrompt({
      rateId: rate.id,
      label: rate.label,
      unit: rate.unit,
      initialPrice: initial,
      pendingDelta,
    });
    setPriceDraft(initial);
    setPriceError(null);
  };

  const applyQty = (rateId: string, nextVal: number) => {
    const clamped = Math.max(0, Math.round(nextVal * 1000) / 1000);
    setRawQty((prev) => ({
      ...prev,
      [rateId]: clamped === 0 ? "" : String(clamped),
    }));
  };

  const handleStep = (rate: (typeof rates)[number], delta: number) => {
    const currentPrice = getEffectivePrice(rate.id, rate.price);
    if (delta > 0 && currentPrice === null) {
      openPriceSheet(rate, delta);
      return;
    }
    setRawQty((prev) => {
      const cur = parseDecimalInput(prev[rate.id] ?? "") ?? 0;
      const clamped = Math.max(0, Math.round((cur + delta) * 1000) / 1000);
      return {
        ...prev,
        [rate.id]: clamped === 0 ? "" : String(clamped),
      };
    });
  };

  const handleQtyInput = (rate: (typeof rates)[number], text: string) => {
    // Allow digits, one decimal point, empty string
    if (text !== "" && !/^\d*\.?\d*$/.test(text)) return;
    setRawQty((prev) => ({ ...prev, [rate.id]: text }));
    const parsed = parseDecimalInput(text);
    const currentPrice = getEffectivePrice(rate.id, rate.price);
    if (parsed !== null && parsed > 0 && currentPrice === null) {
      openPriceSheet(rate);
    }
  };

  const submitPrice = async (ev: Event) => {
    ev.preventDefault();
    if (!pricePrompt) return;
    const parsed = parseDecimalInput(priceDraft);
    if (parsed === null || parsed < 0) {
      setPriceError(strings.enterValidNumber);
      return;
    }
    const ok = await onSaveRatePrice(pricePrompt.rateId, parsed);
    if (!ok) {
      setPriceError(strings.saveFailed);
      return;
    }
    if (pricePrompt.pendingDelta && pricePrompt.pendingDelta > 0) {
      const cur = quantities[pricePrompt.rateId] ?? 0;
      applyQty(pricePrompt.rateId, cur + pricePrompt.pendingDelta);
    }
    setPricePrompt(null);
    setPriceError(null);
  };

  const commitBill = async (
    extraValues: Record<string, FieldValue> = {},
  ): Promise<boolean> => {
    const items: CalculatorLineItem[] = bill.lines
      .filter((l) => l.price !== null)
      .map((l) => ({
        rateId: l.rateId,
        label: l.label,
        unit: l.unit,
        quantity: l.quantity,
        price: l.price!,
        amountPaise: l.amountPaise,
      }));

    const ok = await onSaveBill(
      {
        ...extraValues,
        amount: fromPaise(bill.totalPaise),
        quantity: bill.totalQuantity,
      },
      items,
    );
    if (ok) {
      setRawQty({});
    }
    return ok;
  };

  const handleSaveClick = () => {
    if (bill.lines.length === 0) {
      firstInputRef.current?.focus();
      return;
    }
    if (bill.hasMissingPrice) {
      const missingLine = bill.lines.find((l) => l.price === null);
      const rate = rates.find((r) => r.id === missingLine?.rateId);
      if (rate) {
        openPriceSheet(rate);
        return;
      }
    }
    if (spec.fields.length > 0) {
      setExtraSheetOpen(true);
      return;
    }
    void commitBill();
  };

  const clearBill = () => {
    setRawQty({});
  };

  const hasItems = bill.lines.length > 0;

  return (
    <>
      <HeroHeader
        spec={spec}
        totals={totals}
        records={records}
        effSettings={effSettings}
        now={now}
        embedded={embedded}
        onSaveSetting={onSaveSetting}
        onEditSetting={onEditSetting}
      />

      <main class="wu-body" style={{ paddingBottom: "152px" }}>
        <div class="wu-list" style={{ marginTop: "14px" }}>
          {rates.map((rate, idx) => {
            const effPrice = getEffectivePrice(rate.id, rate.price);
            const qty = quantities[rate.id] ?? 0;
            const line = bill.lines.find((l) => l.rateId === rate.id);

            return (
              <div
                key={rate.id}
                class={`wu-rate-row ${qty > 0 ? "wu-rate-row--active" : ""}`}
              >
                <div class="wu-rate-info">
                  <div class="wu-rate-name">{rate.label}</div>
                  {effPrice === null ? (
                    <button
                      type="button"
                      class="wu-rate-price-btn wu-rate-price-btn--missing"
                      onClick={() => openPriceSheet(rate)}
                    >
                      <UiIcon name="edit" size={18} />
                      <span>
                        {strings.setPrice} · {rate.unit}
                      </span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      class="wu-rate-price-btn wu-num"
                      onClick={() => openPriceSheet(rate)}
                      aria-label={`${strings.editPrice}: ${rate.label}`}
                    >
                      <span>
                        {formatMoney(effPrice)} / {rate.unit}
                      </span>
                      <UiIcon name="edit" size={15} />
                    </button>
                  )}
                  {line && line.price !== null && (
                    <div class="wu-rate-subtotal">
                      {formatQuantity(line.quantity)} × {formatMoney(line.price)} ={" "}
                      {formatMoneyPaise(line.amountPaise)}
                    </div>
                  )}
                </div>

                <div class="wu-stepper">
                  <button
                    type="button"
                    class="wu-step-btn"
                    onClick={() => handleStep(rate, -1)}
                    aria-label={`- ${rate.label}`}
                  >
                    <UiIcon name="minus" size={22} />
                  </button>
                  <input
                    ref={idx === 0 ? firstInputRef : undefined}
                    type="text"
                    inputMode="decimal"
                    class="wu-qty-input"
                    aria-label={`${rate.label} (${rate.unit})`}
                    value={rawQty[rate.id] ?? ""}
                    placeholder="0"
                    onInput={(e) =>
                      handleQtyInput(rate, (e.target as HTMLInputElement).value)
                    }
                  />
                  <button
                    type="button"
                    class="wu-step-btn wu-step-btn--plus"
                    onClick={() => handleStep(rate, 1)}
                    aria-label={`+ ${rate.label}`}
                  >
                    <UiIcon name="plus" size={22} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {records.length > 0 && (
          <>
            <button
              type="button"
              class="wu-toggle-row"
              aria-expanded={showBills}
              onClick={() => setShowBills((s) => !s)}
            >
              <span>
                {strings.recentBills} ({records.length})
              </span>
              <UiIcon
                name="chevronDown"
                size={22}
                class={`wu-toggle-chevron ${showBills ? "wu-toggle-chevron--open" : ""}`}
              />
            </button>

            {showBills && (
              <div class="wu-list">
                {records.slice(0, 30).map((rec) => {
                  const amt = Number(rec.values.amount ?? 0);
                  const qty = Number(rec.values.quantity ?? 0);
                  const dateLabel = formatShortDate(
                    localDateKey(rec.created),
                    now,
                    spec.lang,
                  );
                  const summary = rec.billItems
                    ?.map((it) => `${it.label} × ${formatQuantity(it.quantity)}`)
                    .join(", ");

                  return (
                    <div key={rec.id} class="wu-row">
                      <div class="wu-row-main">
                        <div class="wu-row-title wu-num">
                          {formatMoney(amt)}
                        </div>
                        <div class="wu-row-meta">
                          <span>{dateLabel}</span>
                          {summary ? (
                            <span>{summary}</span>
                          ) : (
                            <span class="wu-num">{formatQuantity(qty)}</span>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        class="wu-step-btn"
                        aria-label={strings.delete}
                        onClick={() => onDeleteRecord(rec)}
                      >
                        <UiIcon name="trash" size={20} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </main>

      <div class="wu-dock">
        <div class="wu-bill-strip">
          <div class="wu-bill-strip-left">
            <span class="wu-bill-strip-label">{strings.runningBill}</span>
            {hasItems && (
              <button
                type="button"
                class="wu-clear-pill"
                onClick={clearBill}
              >
                <UiIcon name="close" size={16} />
                <span>{strings.clear}</span>
              </button>
            )}
          </div>
          <span class="wu-bill-strip-total">
            {formatMoneyPaise(bill.totalPaise)}
          </span>
        </div>
        <div class="wu-dock-row">
          <button type="button" class="wu-main-btn" onClick={handleSaveClick}>
            <UiIcon name="check" size={24} />
            <span>
              {hasItems
                ? `${spec.action.label} · ${formatMoneyPaise(bill.totalPaise)}`
                : spec.action.label}
            </span>
          </button>
          {micSlot}
        </div>
      </div>

      {pricePrompt && (
        <div
          class="wu-sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={pricePrompt.label}
        >
          <form class="wu-sheet" onSubmit={submitPrice} noValidate>
            <header class="wu-sheet-header">
              <h2 class="wu-sheet-title">{pricePrompt.label}</h2>
              <button
                type="button"
                class="wu-sheet-close"
                onClick={() => setPricePrompt(null)}
                aria-label={strings.cancel}
              >
                <UiIcon name="close" size={22} />
              </button>
            </header>
            <div class="wu-sheet-body">
              <div class="wu-field">
                <label class="wu-field-label" for="wu-rate-price-input">
                  <span>
                    {strings.pricePerUnit} {pricePrompt.unit}
                  </span>
                </label>
                <div class="wu-money-wrap">
                  <span class="wu-money-symbol" aria-hidden="true">
                    ₹
                  </span>
                  <input
                    id="wu-rate-price-input"
                    type="text"
                    inputMode="decimal"
                    autoFocus
                    class={`wu-input wu-input--money ${priceError ? "wu-input--error" : ""}`}
                    value={priceDraft}
                    onInput={(e) => {
                      setPriceDraft((e.target as HTMLInputElement).value);
                      setPriceError(null);
                    }}
                  />
                </div>
                {priceError && <div class="wu-field-error">{priceError}</div>}
              </div>
            </div>
            <footer class="wu-sheet-footer">
              <button type="submit" class="wu-main-btn">
                <UiIcon name="check" size={24} />
                <span>{strings.save}</span>
              </button>
            </footer>
          </form>
        </div>
      )}

      {extraSheetOpen && (
        <EntrySheet
          spec={spec}
          title={`${spec.action.label} · ${formatMoneyPaise(bill.totalPaise)}`}
          knownPeople={[]}
          effSettings={effSettings}
          onSave={async (res: EntrySheetResult) => {
            const ok = await commitBill(res.values);
            if (ok) setExtraSheetOpen(false);
            return ok;
          }}
          onClose={() => setExtraSheetOpen(false)}
        />
      )}
    </>
  );
}
