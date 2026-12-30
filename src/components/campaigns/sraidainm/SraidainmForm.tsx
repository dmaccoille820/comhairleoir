"use client";

import { useState, type FormEvent } from "react";
import type { PublicStreet } from "./SraidainmMap";

interface SraidainmFormProps {
  selectedStreet: PublicStreet | null;
  draftPin: { lat: number; lng: number } | null;
  threshold: number;
  onClearSelection: () => void;
  onSuccess: () => Promise<void> | void;
}

export default function SraidainmForm({
  selectedStreet,
  draftPin,
  threshold,
  onClearSelection,
  onSuccess,
}: SraidainmFormProps) {
  const [nameEn, setNameEn] = useState("");
  const [nameGa, setNameGa] = useState("");
  const [deaWard, setDeaWard] = useState("");
  const [councilArea, setCouncilArea] = useState("Comhairle Cathrach Bhéal Feirste");
  const [proposedNameGa, setProposedNameGa] = useState("");
  const [signageType, setSignageType] = useState<"DUAL_LANGUAGE" | "IRISH_ONLY">(
    "DUAL_LANGUAGE"
  );

  // Resident PII (stored privately under UK GDPR)
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [addressLine, setAddressLine] = useState("");
  const [postcode, setPostcode] = useState("");
  const [privateNote, setPrivateNote] = useState("");
  const [gdprConsent, setGdprConsent] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!selectedStreet && !draftPin) {
      setErrorMsg(
        "Roghnaigh sráid ar an léarscáil nó cliceáil ar áit ar an léarscáil chun sráid nua a chur leis."
      );
      return;
    }

    setSubmitting(true);

    try {
      const payload = selectedStreet
        ? {
          streetId: selectedStreet.id,
          proposedNameGa,
          signageType,
          fullName,
          email,
          phone,
          addressLine,
          postcode,
          privateNote,
          gdprConsent,
        }
        : {
          nameEn,
          nameGa,
          deaWard,
          councilArea,
          latitude: draftPin?.lat,
          longitude: draftPin?.lng,
          proposedNameGa: proposedNameGa || nameGa,
          signageType,
          fullName,
          email,
          phone,
          addressLine,
          postcode,
          privateNote,
          gdprConsent,
        };

      const res = await fetch("/api/campaigns/sraidainm/support", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = (await res.json()) as {
        message?: string;
        error?: string;
        issues?: Record<string, string[] | undefined>;
        street?: {
          nameEn: string;
          verifiedCount: number;
          threshold: number;
          thresholdReached: boolean;
          githubSynced: boolean;
        };
      };

      if (!res.ok) {
        const issueDetails = data.issues
          ? Object.entries(data.issues)
            .flatMap(([field, msgs]) =>
              (msgs ?? []).map((m) => `${field}: ${m}`)
            )
            .join(" • ")
          : "";
        setErrorMsg(
          issueDetails
            ? `${data.error ?? "Bailíochtú teipthe"} (${issueDetails})`
            : (data.error ?? "Theip ar an aighneacht. Seiceáil na réimsí.")
        );
        return;
      }

      const syncedNote = data.street?.githubSynced
        ? " Tá an tairseach sroichte agus tá cás oibre cruthaithe go huathoibríoch ar bhord an chomhairleora!"
        : data.street
          ? ` (${data.street.verifiedCount}/${data.street.threshold} tacaíocht ar ${data.street.nameEn})`
          : "";

      setSuccessMsg(`${data.message ?? "Cláraithe!"}${syncedNote}`);
      setFullName("");
      setEmail("");
      setPhone("");
      setAddressLine("");
      setPostcode("");
      setPrivateNote("");
      setProposedNameGa("");
      setGdprConsent(false);

      await onSuccess();
    } catch {
      setErrorMsg("Earráid líonra. Bain triail eile as ar ball.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            Cláraigh Tacaíocht - Sráidainm
          </h2>
          <p className="text-xs text-slate-500">
            Tairseach uathoibrithe: {threshold} tacaíocht in aghaidh na sráide.
          </p>
        </div>
        {(selectedStreet || draftPin) && (
          <button
            type="button"
            onClick={onClearSelection}
            className="text-xs font-medium text-slate-500 underline hover:text-slate-800"
          >
            Glan rogha
          </button>
        )}
      </div>

      {/* Selected or New Street Summary */}
      {selectedStreet ? (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-950">
          <div className="font-semibold">
            {selectedStreet.nameEn}
            {selectedStreet.nameGa ? ` / ${selectedStreet.nameGa}` : ""}
            {selectedStreet.nameGa &&
            (selectedStreet.irishFormStatus === "candidate" ||
              !selectedStreet.irishFormStatus)
              ? " (iarrthóir)"
              : ""}
            {selectedStreet.requiredSignatures}
            {selectedStreet.etymologyNote}
          </div>
          <div className="text-xs text-emerald-800">
            {selectedStreet.deaWards} &bull; {selectedStreet.verifiedCount}/{selectedStreet.requiredSignatures}{" "}
            tacaíocht go dtí seo
          </div>
        </div>
      ) : draftPin ? (
        <div className="space-y-3 rounded-lg border border-purple-200 bg-purple-50/70 p-3">
          <div className="text-xs font-medium text-purple-900">
            Sráid nua ag ({draftPin.lat}, {draftPin.lng})
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs font-medium text-slate-700">
              Ainm na Sráide (Béarla) *
              <input
                type="text"
                required
                value={nameEn}
                onChange={(e) => setNameEn(e.target.value)}
                placeholder="m.sh. Falls Road"
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900"
              />
            </label>
            <label className="block text-xs font-medium text-slate-700">
              Ainm Gaeilge (má tá ar eolas)
              <input
                type="text"
                value={nameGa}
                onChange={(e) => setNameGa(e.target.value)}
                placeholder="m.sh. Bóthar na bhFál"
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900"
              />
            </label>
            <label className="block text-xs font-medium text-slate-700">
              Toghlimistéar / Barda (DEA) *
              <input
                type="text"
                required
                value={deaWard}
                onChange={(e) => setDeaWard(e.target.value)}
                placeholder="m.sh. Black Mountain"
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900"
              />
            </label>
            <label className="block text-xs font-medium text-slate-700">
              Comhairle Áitiúil *
              <input
                type="text"
                required
                value={councilArea}
                onChange={(e) => setCouncilArea(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900"
              />
            </label>
          </div>
        </div>
      ) : (
        <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-3 text-xs text-slate-600">
          Cliceáil ar mharcóir ar an léarscáil chun tacú le sráid atá ann cheana, nó
          cliceáil ar aon áit ar an léarscáil chun sráid nua a mharcáil.
        </div>
      )}

      {/* Signage Preference */}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-xs font-medium text-slate-700">
          Cineál Comhartha
          <select
            value={signageType}
            onChange={(e) =>
              setSignageType(e.target.value as "DUAL_LANGUAGE" | "IRISH_ONLY")
            }
            className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900"
          >
            <option value="DUAL_LANGUAGE">Dátheangach (Béarla + Gaeilge)</option>
            <option value="IRISH_ONLY">Gaeilge Amháin</option>
          </select>
        </label>

        <label className="block text-xs font-medium text-slate-700">
          Moladh Litrithe Gaeilge (roghnach)
          <input
            type="text"
            value={proposedNameGa}
            onChange={(e) => setProposedNameGa(e.target.value)}
            placeholder="Má tá athrú molta agat"
            className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900"
          />
        </label>
      </div>

      {/* Private Resident Details (GDPR-protected) */}
      <div className="border-t border-slate-200 pt-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">
            Do Shonraí (Príobháideach / GDPR)
          </span>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
            Ní nochtar go poiblí ná ar GitHub
          </span>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-xs font-medium text-slate-700">
            Ainm Iomlán *
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-900"
            />
          </label>
          <label className="block text-xs font-medium text-slate-700">
            Seoladh Ríomhphoist *
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-900"
            />
          </label>
          <label className="block text-xs font-medium text-slate-700">
            Seoladh Baile (líne 1) *
            <input
              type="text"
              required
              value={addressLine}
              onChange={(e) => setAddressLine(e.target.value)}
              placeholder="Uimhir tí & sráid"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-900"
            />
          </label>
          <label className="block text-xs font-medium text-slate-700">
            Cód Poist *
            <input
              type="text"
              required
              value={postcode}
              onChange={(e) => setPostcode(e.target.value)}
              placeholder="m.sh. BT12 6AB"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm uppercase text-slate-900"
            />
          </label>
        </div>

        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="block text-xs font-medium text-slate-700">
            Fón (roghnach)
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-900"
            />
          </label>
          <label className="block text-xs font-medium text-slate-700">
            Nóta Príobháideach don Chomhairleoir
            <input
              type="text"
              value={privateNote}
              onChange={(e) => setPrivateNote(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-900"
            />
          </label>
        </div>
      </div>

      {/* GDPR Explicit Consent */}
      <label className="flex items-start gap-2.5 rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
        <input
          type="checkbox"
          required
          checked={gdprConsent}
          onChange={(e) => setGdprConsent(e.target.checked)}
          className="mt-0.5 h-4 w-4 rounded border-slate-300"
        />
        <span>
          Toilím leis an gComhairleoir Áitiúil mo shonraí a stóráil go slán faoi rialacha
          UK GDPR chun mo thacaíocht don fheachtas &ldquo;Sráidainm&rdquo; a fhíorú. Ní
          fhoilseofar m&apos;ainm ná mo sheoladh go poiblí.
        </span>
      </label>

      {errorMsg && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
          {errorMsg}
        </div>
      )}

      {successMsg && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
          {successMsg}
        </div>
      )}

      <button
        type="submit"
        disabled={submitting}
        className="rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {submitting ? "Á sheoladh..." : "Cuir Tacaíocht Isteach"}
      </button>
    </form>
  );
}
