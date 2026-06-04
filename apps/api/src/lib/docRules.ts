import type { RequestType } from "@prisma/client";

export interface DocRule {
  docType: string;
  label: string;
  multiple: boolean;
  required: boolean;
  /** Only required after this status is reached */
  requiredAfterStatus?: string;
}

const RULES: Record<RequestType, DocRule[]> = {
  FOREIGN_MOBILITY: [
    { docType: "CERTIFICADO_NOTAS", label: "Certificado de Notas", multiple: false, required: true },
    { docType: "SILABO", label: "Sílabo(s)", multiple: true, required: false },
    { docType: "ID_DOC", label: "Documento de Identidad", multiple: false, required: false },
  ],
  EXTERNAL_TRANSFER: [
    { docType: "CERTIFICADOS_ESTUDIOS", label: "Certificados de Estudios", multiple: true, required: true },
    { docType: "SILABOS", label: "Sílabos", multiple: true, required: true },
    { docType: "PAGO_MATRICULA", label: "Comprobante de Pago (Matrícula + 1ª cuota)", multiple: false, required: true, requiredAfterStatus: "PAYMENT_PENDING" },
    { docType: "RESOLUCION_FIRMADA", label: "Resolución firmada (Decanatura)", multiple: false, required: false },
  ],
};

export function getDocRules(requestType: RequestType): DocRule[] {
  return RULES[requestType] ?? [];
}

export function getMissingDocs(
  requestType: RequestType,
  currentStatus: string,
  uploadedDocTypes: string[],
): DocRule[] {
  return getDocRules(requestType).filter((rule) => {
    if (!rule.required) return false;
    if (rule.requiredAfterStatus) {
      const ORDER = ["CREATED", "EP_REVIEW", "SUBSANACION", "EP_APPROVED", "PAYMENT_PENDING", "EP_REPORT_EMITTED", "DECANATURA_RESOLUTION", "OSAR_PROCESSING", "CLOSED", "EXPIRED"];
      const currentIdx = ORDER.indexOf(currentStatus);
      const requiredIdx = ORDER.indexOf(rule.requiredAfterStatus);
      if (currentIdx < requiredIdx) return false;
    }
    return !uploadedDocTypes.includes(rule.docType);
  });
}
