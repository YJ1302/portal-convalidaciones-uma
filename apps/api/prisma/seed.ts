import { PrismaClient, Role } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

const ROLES: Role[] = ["CONVENIOS", "ADMISION", "EP", "DECANATURA", "OSAR", "ADMIN"];

const TEMPLATES = [
  {
    kind: "INFORME",
    title: "Informe de Convalidación de Asignaturas",
    content: JSON.stringify({
      title: "Informe de Convalidación de Asignaturas",
      subtitle: "Escuela Profesional — Universidad María Auxiliadora",
      sections: [
        {
          heading: "DATOS DE LA SOLICITUD",
          fields: [
            { label: "Código de seguimiento", key: "trackingCode" },
            { label: "Tipo de solicitud", key: "requestType" },
            { label: "DNI del estudiante", key: "studentDni" },
            { label: "Email del estudiante", key: "studentEmail" },
            { label: "Fecha del informe", key: "date" },
            { label: "Elaborado por", key: "createdBy" },
          ],
        },
        {
          heading: "RESOLUCIÓN ACADÉMICA",
          body: "La Dirección de la Escuela Profesional, habiendo revisado el expediente {{trackingCode}} correspondiente al estudiante con DNI {{studentDni}}, y verificado que los certificados presentados cumplen con los requisitos establecidos en el Reglamento de Convalidaciones vigente, emite el presente INFORME favorable para la convalidación solicitada, adjuntando la ficha técnica correspondiente.",
        },
        {
          heading: "FUNDAMENTOS",
          body: "El presente informe se emite en cumplimiento del procedimiento PR-CONV establecido por la Universidad María Auxiliadora para la {{requestType}}, de conformidad con el Reglamento General de Convalidaciones aprobado por el Consejo Universitario.",
        },
        {
          heading: "FIRMA Y VALIDACIÓN",
          fields: [
            { label: "Estado actual", key: "status" },
            { label: "Área responsable", key: "assignedRole" },
            { label: "Año académico", key: "year" },
          ],
        },
      ],
    }),
  },
  {
    kind: "FICHA_TECNICA",
    title: "Ficha Técnica de Convalidación",
    content: JSON.stringify({
      title: "Ficha Técnica de Convalidación",
      subtitle: "Documento complementario al Informe — Uso interno",
      sections: [
        {
          heading: "IDENTIFICACIÓN",
          fields: [
            { label: "Código", key: "trackingCode" },
            { label: "Tipo", key: "requestType" },
            { label: "DNI", key: "studentDni" },
            { label: "Fecha", key: "date" },
          ],
        },
        {
          heading: "ANÁLISIS TÉCNICO",
          body: "Se verificó la equivalencia de contenidos silábicos entre las asignaturas cursadas en la institución de origen y las asignaturas del plan de estudios vigente de la carrera, conforme al Artículo 12 del Reglamento de Convalidaciones. El resultado del análisis determina la procedencia de la convalidación solicitada para el expediente {{trackingCode}}.",
        },
        {
          heading: "RESULTADO",
          body: "PROCEDENTE — Se eleva a Decanatura para emisión de la resolución correspondiente.",
        },
      ],
    }),
  },
  {
    kind: "RESOLUCION",
    title: "Resolución de Convalidación de Asignaturas",
    content: JSON.stringify({
      title: "Resolución de Convalidación de Asignaturas N° {{trackingCode}}-{{year}}",
      subtitle: "Decanatura — Universidad María Auxiliadora",
      sections: [
        {
          heading: "VISTO",
          body: "El Informe de Convalidación emitido por la Dirección de la Escuela Profesional para el estudiante con DNI {{studentDni}}, correspondiente al expediente {{trackingCode}}, mediante el cual se pronuncia favorablemente respecto a la convalidación de asignaturas solicitada.",
        },
        {
          heading: "CONSIDERANDO",
          body: "Que, el artículo 8 del Reglamento de Convalidaciones establece la competencia del Decano para emitir resoluciones de convalidación; que, el procedimiento {{requestType}} ha sido tramitado conforme a las disposiciones vigentes; y que, el informe técnico de la Escuela Profesional concluye favorablemente.",
        },
        {
          heading: "RESUELVE",
          body: "PRIMERO: APROBAR la convalidación de asignaturas del estudiante con DNI {{studentDni}}, conforme al informe técnico adjunto, expediente {{trackingCode}}. SEGUNDO: REMITIR la presente resolución a la Oficina de Servicios Académicos y Registro (OSAR) para los fines de regularización de matrícula y registro académico. TERCERO: NOTIFICAR al estudiante mediante copia de la presente resolución.",
        },
        {
          heading: "DATOS DE EMISIÓN",
          fields: [
            { label: "Fecha de resolución", key: "date" },
            { label: "Año académico", key: "year" },
            { label: "Expediente", key: "trackingCode" },
            { label: "Estado del proceso", key: "status" },
          ],
        },
      ],
    }),
  },
];

async function main() {
  const password = "Password1!";
  const hash = await bcrypt.hash(password, 10);

  for (const role of ROLES) {
    const slug = role.toLowerCase();
    const email = `${slug}@uma.edu`;
    await prisma.user.upsert({
      where: { email },
      update: {},
      create: { email, passwordHash: hash, name: `Staff ${role}`, role },
    });
    console.log(`  seeded  ${email}  /  ${password}  (${role})`);
  }

  const adminEmail = "admin@uma.edu";
  await prisma.user.upsert({
    where: { email: adminEmail },
    update: {},
    create: { email: adminEmail, passwordHash: hash, name: "Admin Principal", role: "ADMIN" },
  });
  console.log(`  seeded  ${adminEmail}  /  ${password}  (ADMIN)`);

  for (const tpl of TEMPLATES) {
    await prisma.template.upsert({
      where: { kind: tpl.kind },
      update: { title: tpl.title, content: tpl.content },
      create: tpl,
    });
    console.log(`  seeded template  ${tpl.kind}`);
  }

  console.log("\nSeed complete.");
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
