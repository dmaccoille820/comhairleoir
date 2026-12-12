import { z } from "zod";

export const WORK_TYPES = ["Obair Cháis", "Coiste", "Obair Pháirtí", "Feachtas"] as const;
export type WorkType = (typeof WORK_TYPES)[number];

export const PROJECT_STATUSES = ["Nua", "Ar Siúl", "Ag Fanacht", "Críochnaithe"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const PROJECT_PRIORITIES = ["Íseal", "Meánach", "Ard", "Práinneach"] as const;
export type ProjectPriority = (typeof PROJECT_PRIORITIES)[number];

export const sraidainmSupportSchema = z
  .object({
    // Either select an existing street by ID OR supply details for a new street pin
    streetId: z.string().min(1).optional(),
    nameEn: z.string().trim().min(2, "Cuir isteach ainm na sráide i mBéarla (2+ litir)").max(120).optional(),
    nameGa: z.string().trim().max(120).optional().or(z.literal("")),
    deaWard: z.string().trim().min(2, "Cuir isteach an Toghlimistéar / Barda (2+ litir)").max(80).optional(),
    councilArea: z
      .string()
      .trim()
      .min(2, "Cuir isteach ainm na comhairle")
      .max(100)
      .default("Comhairle Cathrach Bhéal Feirste"),
    postcodePrefix: z
      .string()
      .trim()
      .regex(/^[A-Z]{1,2}\d[A-Z\d]?$/i, "Réimír phoist neamhbhailí (m.sh. BT12)")
      .optional()
      .or(z.literal("")),
    latitude: z.number().min(-90, "Domhanleithead neamhbhailí").max(90, "Domhanleithead neamhbhailí").optional(),
    longitude: z.number().min(-180, "Domhanfhad neamhbhailí").max(180, "Domhanfhad neamhbhailí").optional(),

    // Resident / Constituent details (strictly private under UK GDPR)
    fullName: z.string().trim().min(2, "Tá d'ainm ag teastáil (2+ litir)").max(120),
    email: z.string().trim().email("Seoladh ríomhphoist neamhbhailí").toLowerCase(),
    phone: z.string().trim().max(30).optional().or(z.literal("")),
    addressLine: z.string().trim().min(2, "Cuir isteach do sheoladh").max(200),
    postcode: z
      .string()
      .trim()
      .min(3, "Cuir isteach do chód poist (3+ carachtar)")
      .max(12)
      .transform((v) => v.toUpperCase()),

    proposedNameGa: z.string().trim().max(120).optional().or(z.literal("")),
    signageType: z.enum(["DUAL_LANGUAGE", "IRISH_ONLY"]).default("DUAL_LANGUAGE"),
    privateNote: z.string().trim().max(500).optional().or(z.literal("")),

    // Explicit GDPR opt-in must be true
    gdprConsent: z.literal(true, {
      message:
        "Ní mór duit toiliú leis an bpolasaí príobháideachais (GDPR) chun leanúint ar aghaidh.",
    }),
  })
  .refine(
    (data) => {
      if (data.streetId) return true;
      return Boolean(
        data.nameEn &&
          data.deaWard &&
          typeof data.latitude === "number" &&
          typeof data.longitude === "number"
      );
    },
    {
      message:
        "Roghnaigh sráid ar an léarscáil nó cuir isteach ainm na sráide, an barda, agus comhordanáidí.",
      path: ["streetId"],
    }
  );

export type SraidainmSupportInput = z.infer<typeof sraidainmSupportSchema>;
