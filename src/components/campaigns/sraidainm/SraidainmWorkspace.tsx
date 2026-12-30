"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useState } from "react";
import SraidainmForm from "./SraidainmForm";
import type { PublicStreet } from "./SraidainmMap";

// Leaflet relies on window/document; load strictly on the client.
const SraidainmMap = dynamic(() => import("./SraidainmMap"), {
  ssr: false,
  loading: () => (
    <div className="flex h-[440px] w-full items-center justify-center rounded-xl border border-slate-200 bg-slate-100 text-sm text-slate-500">
      Ag lódáil na léarscáile...
    </div>
  ),
});

interface ApiStreetsResponse {
  campaign: {
    id: string;
    slug: string;
    title: string;
    titleGa: string;
    threshold: number;
  };
  streets: PublicStreet[];
}

export default function SraidainmWorkspace() {
  const [streets, setStreets] = useState<PublicStreet[]>([]);
  const [threshold, setThreshold] = useState(10);
  const [selectedStreet, setSelectedStreet] = useState<PublicStreet | null>(null);
  const [draftPin, setDraftPin] = useState<{ lat: number; lng: number } | null>(
    null
  );
  const [loading, setLoading] = useState(true);

  const fetchStreets = useCallback(async () => {
    try {
      const res = await fetch("/api/campaigns/sraidainm/streets", {
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = (await res.json()) as ApiStreetsResponse;
      setStreets(data.streets);
      setThreshold(data.campaign.threshold);

      if (selectedStreet) {
        const refreshed = data.streets.find((s) => s.id === selectedStreet.id);
        setSelectedStreet(refreshed ?? null);
      }
    } finally {
      setLoading(false);
    }
  }, [selectedStreet]);

  useEffect(() => {
    void fetchStreets();
    // Load street summaries on initial mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleSelectStreet(street: PublicStreet) {
    setSelectedStreet(street);
    setDraftPin(null);
  }

  function handlePickCoordinates(lat: number, lng: number) {
    setSelectedStreet(null);
    setDraftPin({ lat, lng });
  }

  function handleClearSelection() {
    setSelectedStreet(null);
    setDraftPin(null);
  }

  return (
    <div className="space-y-8">
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <SraidainmMap
            streets={streets}
            threshold={threshold}
            selectedStreetId={selectedStreet?.id ?? null}
            draftPin={draftPin}
            onSelectStreet={handleSelectStreet}
            onPickCoordinates={handlePickCoordinates}
          />
        </div>
        <div className="lg:col-span-5">
          <SraidainmForm
            selectedStreet={selectedStreet}
            draftPin={draftPin}
            threshold={threshold}
            onClearSelection={handleClearSelection}
            onSuccess={fetchStreets}
          />
        </div>
      </div>

      {/* Public Non-PII Street Progress Table */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h3 className="text-base font-semibold text-slate-900">
          Dul Chun Cinn na Sráideanna (Sonraí Comhiomlánaithe)
        </h3>
        <p className="mt-1 text-xs text-slate-500">
          Ní thaispeántar ach líon iomlán na dtacaíochtaí anseo - tá sonraí pearsanta
          cosanta sa bhunachar sonraí.
        </p>

        {loading ? (
          <p className="mt-4 text-sm text-slate-500">Ag lódáil...</p>
        ) : streets.length === 0 ? (
          <p className="mt-4 text-sm text-slate-500">
            Níl aon sráid cláraithe fós. Cliceáil ar an léarscáil thuas chun an chéad
            tsráid a chur leis!
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="py-2 pr-4">Sráid</th>
                  <th className="py-2 pr-4">Barda (DEA)</th>
                  <th className="py-2 pr-4">Tacaíocht</th>
                  <th className="py-2">Stádas GitHub</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {streets.map((street) => {
                  const pct = Math.min(
                    100,
                    Math.round((street.verifiedCount / street.requiredSignatures) * 100)
                  );
                  return (
                    <tr
                      key={street.id}
                      onClick={() => handleSelectStreet(street)}
                      className="cursor-pointer hover:bg-slate-50"
                    >
                      <td className="py-2.5 pr-4 font-medium text-slate-900">
                        {street.nameEn}
                        {street.nameGa && (
                          <span className="block text-xs font-normal text-slate-500">
                            {street.nameGa}
                            {(street.irishFormStatus === "candidate" ||
                              !street.irishFormStatus) && (
                              <span className="ml-1 text-amber-800">(iarrthóir - candidate)</span>
                            )}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 pr-4 text-slate-600">{street.deaWards}</td>
                      <td className="py-2.5 pr-4">
                        <div className="flex items-center gap-2">
                          <div className="h-2 w-24 overflow-hidden rounded-full bg-slate-200">
                            <div
                              className="h-full bg-emerald-600"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="text-xs font-medium text-slate-700">
                            {street.verifiedCount}/{street.requiredSignatures} fíoraithe
                            {street.rawSupportCount > street.verifiedCount && (
                              <span className="ml-1 text-slate-400">
                                ({street.rawSupportCount} iomlán)
                              </span>
                            )}
                          </span>
                        </div>
                      </td>
                      <td className="py-2.5 text-xs">
                        {street.githubIssueNumber ? (
                          <span className="inline-flex items-center rounded-full bg-emerald-100 px-2.5 py-0.5 font-medium text-emerald-800">
                            Issue #{street.githubIssueNumber}
                          </span>
                        ) : street.verifiedCount >= threshold ? (
                          <span className="inline-flex items-center rounded-full bg-amber-100 px-2.5 py-0.5 font-medium text-amber-800">
                            Ag feitheamh ar shioncrónú
                          </span>
                        ) : (
                          <span className="text-slate-400">Ag bailiú</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
