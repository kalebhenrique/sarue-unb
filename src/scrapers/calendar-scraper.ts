import fs from "node:fs/promises";
import path from "node:path";
import { extractText } from "unpdf";
import { USER_AGENT, fetchWithRetry } from "./utils.ts";

export interface CalendarEventPeriod {
  inicio: string; // ISO YYYY-MM-DD
  fim: string; // ISO YYYY-MM-DD
  raw: string; // Texto original (ex: "10/08 a 14/12/2026")
}

export interface CalendarEventDeadline {
  limite: string; // ISO YYYY-MM-DD
  raw: string; // Texto original (ex: "Até 12/11/2026")
}

export interface ScrapedAcademicCalendar {
  semester: string; // "2026.2"
  year: string; // "2026"
  period: string; // "2"
  label: string; // "2026 • 2º semestre"
  isCurrent?: boolean;
  periodoLetivo?: CalendarEventPeriod;
  periodoAulas?: CalendarEventPeriod;
  periodoMatricula?: CalendarEventPeriod;
  periodoRematricula?: CalendarEventPeriod;
  periodoMatriculaExtraordinaria?: CalendarEventPeriod;
  periodoRetirada?: CalendarEventPeriod;
  periodoTrancamentoParcial?: CalendarEventDeadline;
  periodoTrancamentoGeral?: CalendarEventDeadline;
  pdfUrl?: string;
  updatedAt: string;
}

const SAA_CALENDARIOS_URL =
  "https://saa.unb.br/calendario-academico-graduacao/";

function getCurrentAcademicSemester(now = new Date()): {
  year: number;
  period: number;
} {
  const year = now.getFullYear();
  const month = now.getMonth() + 1; // 1-12
  // 1º semestre: Jan-Jul, 2º semestre: Ago-Dez (inclui transição de dezembro antes do verão)
  const period = month >= 8 ? 2 : 1;
  return { year, period };
}

function getPreviousSemesterThreshold(current: {
  year: number;
  period: number;
}): number {
  const prev =
    current.period === 1
      ? { year: current.year - 1, period: 2 }
      : { year: current.year, period: 1 };
  return prev.year * 10 + prev.period;
}

/**
 * Converte data em formato brasileiro (DD/MM/YYYY) para ISO (YYYY-MM-DD).
 */
export function brDateToIso(dateStr: string, defaultYear = "2026"): string {
  const clean = dateStr.trim();
  const parts = clean.split("/");
  if (parts.length === 3) {
    const day = parts[0].padStart(2, "0");
    const month = parts[1].padStart(2, "0");
    const year = parts[2];
    return `${year}-${month}-${day}`;
  }
  if (parts.length === 2) {
    const day = parts[0].padStart(2, "0");
    const month = parts[1].padStart(2, "0");
    return `${defaultYear}-${month}-${day}`;
  }
  return dateStr;
}

function parseDateRange(
  firstCapture: string,
  secondCapture: string | undefined,
  fallbackYear: string,
  joiner: "a" | "e" = "a",
): CalendarEventPeriod {
  let iniPart: string;
  let fimPart: string;

  if (secondCapture) {
    iniPart = firstCapture.trim();
    fimPart = secondCapture.trim();
  } else {
    const split = firstCapture.trim().split(/\s+(?:a|e)\s+/i);
    iniPart = split[0].trim();
    fimPart = (split[1] ?? split[0]).trim();
  }

  const endParts = fimPart.split("/");
  const endYear = endParts.length === 3 ? endParts[2] : fallbackYear;
  const endMonth = Number(endParts[1]);

  const iniParts = iniPart.split("/");
  let iniYear = endYear;
  if (iniParts.length === 3) {
    iniYear = iniParts[2];
  } else if (iniParts.length === 2) {
    const iniMonth = Number(iniParts[1]);
    if (
      !Number.isNaN(iniMonth) &&
      !Number.isNaN(endMonth) &&
      iniMonth > endMonth
    ) {
      iniYear = String(Number(endYear) - 1);
    }
  }

  return {
    inicio: brDateToIso(iniPart, iniYear),
    fim: brDateToIso(fimPart, endYear),
    raw: `${iniPart} ${joiner} ${fimPart}`,
  };
}

/**
 * Extrai o texto limpo de um buffer PDF utilizando unpdf.
 */
export async function extractPdfText(buffer: Uint8Array): Promise<string> {
  const { text } = await extractText(buffer);
  return Array.isArray(text) ? text.join("\n") : text;
}

/**
 * Realiza o parsing do texto de calendários da UnB (Atividades e Matrícula) para compor os marcos temporais.
 */
export function parseCalendarText(
  text: string,
  year: string,
  period: string,
  pdfUrl?: string,
): Partial<ScrapedAcademicCalendar> {
  const current = getCurrentAcademicSemester();
  const result: Partial<ScrapedAcademicCalendar> = {
    semester: `${year}.${period}`,
    year,
    period,
    label: `${year} • ${period}º semestre`,
    isCurrent:
      Number(year) === current.year && Number(period) === current.period,
    pdfUrl,
    updatedAt: new Date().toISOString(),
  };

  // 1. Período de Aulas
  // Ex: "10/08/2026 Primeiro dia de aulas", "11/01/2027 - Primeiro dia de aulas", "14/12/2026 Último dia de aulas"
  const aulasIni =
    text.match(/(\d{2}\/\d{2}\/\d{4})\s*[-–]?\s*Primeiro dia de aulas/i) ||
    text.match(
      /In[íi]cio do per[íi]odo de aulas[^\n]*?(\d{2}\/\d{2}\/\d{4})/i,
    ) ||
    text.match(/(\d{2}\/\d{2})\s*-\s*In[íi]cio do per[íi]odo de aulas/i);

  const aulasFim =
    text.match(/(\d{2}\/\d{2}\/\d{4})\s*[-–]?\s*[Úu]ltimo dia de aulas/i) ||
    text.match(
      /T[ée]rmino do per[íi]odo de aulas[^\n]*?(\d{2}\/\d{2}\/\d{4})/i,
    ) ||
    text.match(/(\d{2}\/\d{2})\s*-\s*T[ée]rmino do per[íi]odo de aulas/i);

  if (aulasIni && aulasFim) {
    const iniStr =
      aulasIni[1].includes("/") && aulasIni[1].split("/").length === 2
        ? `${aulasIni[1]}/${year}`
        : aulasIni[1];
    const fimStr =
      aulasFim[1].includes("/") && aulasFim[1].split("/").length === 2
        ? `${aulasFim[1]}/${year}`
        : aulasFim[1];
    result.periodoAulas = {
      inicio: brDateToIso(iniStr, year),
      fim: brDateToIso(fimStr, year),
      raw: `${iniStr} a ${fimStr}`,
    };
  }

  // 2. Período Letivo
  // Ex: "22/07/2026 Primeiro dia letivo" e "19/12/2026 Último dia letivo"
  // ou (verão) "Período letivo:\n22/12/2026 a 22/02/2027"
  const letivoIni = text.match(/(\d{2}\/\d{2}\/\d{4})\s*[-–]?\s*Primeiro dia letivo/i);
  const letivoFim = text.match(/(\d{2}\/\d{2}\/\d{4})\s*[-–]?\s*[Úu]ltimo dia letivo/i);
  if (letivoIni && letivoFim) {
    result.periodoLetivo = {
      inicio: brDateToIso(letivoIni[1], year),
      fim: brDateToIso(letivoFim[1], year),
      raw: `${letivoIni[1]} a ${letivoFim[1]}`,
    };
  } else {
    const letivoRange = text.match(
      /Per[íi]odo letivo:?\s*(\d{2}\/\d{2}\/\d{4})\s*a\s*(\d{2}\/\d{2}\/\d{4})/i,
    );
    if (letivoRange) {
      result.periodoLetivo = {
        inicio: brDateToIso(letivoRange[1], year),
        fim: brDateToIso(letivoRange[2], year),
        raw: `${letivoRange[1]} a ${letivoRange[2]}`,
      };
    }
  }

  // 3. Período de Solicitação de Matrícula
  // Ex: "Período para solicitação de matrícula de 07h do dia 27/07 até 23h59 do dia 29/07/2026"
  // ou "27/07 a 29/07/2026"
  const matr =
    text.match(
      /solicita[çc][ãa]o de matr[íi]cula[^\n]{0,80}?dia\s+(\d{2}\/\d{2}(?:\/\d{4})?)\s+at[ée][^\n]{0,60}?(\d{2}\/\d{2}\/\d{4})/i,
    ) ||
    text.match(
      /solicita[çc][ãa]o de matr[íi]cula.{0,200}?(\d{2}\/\d{2}(?:\/\d{4})?\s*(?:a|e)\s*\d{2}\/\d{2}\/\d{4})/is,
    ) ||
    text.match(
      /matr[íi]cula[^\n]{0,120}?dia\s+(\d{2}\/\d{2}(?:\/\d{4})?)\s+at[ée][^\n]{0,80}?(\d{2}\/\d{2}\/\d{4})/i,
    );

  if (matr) {
    result.periodoMatricula = parseDateRange(matr[1], matr[2], year, "a");
  }

  // 4. Período de Solicitação de Rematrícula
  // Ex: "03/08 e 04/08/2026" ou "03/08 até 04/08/2026"
  const rematr =
    text.match(
      /solicita[çc][ãa]o de rematr[íi]cula[^\n]{0,80}?dia\s+(\d{2}\/\d{2}(?:\/\d{4})?)\s+at[ée][^\n]{0,60}?(\d{2}\/\d{2}\/\d{4})/i,
    ) ||
    text.match(
      /solicita[çc][ãa]o de rematr[íi]cula.{0,200}?(\d{2}\/\d{2}(?:\/\d{4})?\s*(?:a|e)\s*\d{2}\/\d{2}\/\d{4})/is,
    ) ||
    text.match(
      /rematr[íi]cula.{0,120}?dia\s+(\d{2}\/\d{2}(?:\/\d{4})?)\s+at[ée][^\n]{0,80}?(\d{2}\/\d{2}\/\d{4})/is,
    );

  if (rematr) {
    result.periodoRematricula = parseDateRange(rematr[1], rematr[2], year, "e");
  }

  // 5. Período de Matrícula Extraordinária
  // Evita confundir com "Ajuste de vagas ... (para a matrícula extraordinária)" da coordenação
  const extra =
    text.match(
      /(?<!para a )Matr[íi]cula Extraordin[áa]ria[^\n]{0,100}?dia\s+(\d{2}\/\d{2}(?:\/\d{4})?)\s+at[ée][^\n]{0,60}?(\d{2}\/\d{2}\/\d{4})/i,
    ) ||
    text.match(
      /(?<!para a )Matr[íi]cula Extraordin[áa]ria.{0,200}?(\d{2}\/\d{2}(?:\/\d{4})?\s*(?:a|e)\s*\d{2}\/\d{2}\/\d{4})/is,
    );

  if (extra) {
    result.periodoMatriculaExtraordinaria = parseDateRange(
      extra[1],
      extra[2],
      year,
      "a",
    );
  }

  // 6. Período de Retirada de Disciplina(s)
  // Ex: "RETIRADA DE DISCIPLINA(S) Estudante 07/08 a 14/08/2026 Solicitação de Retirada de disciplina(s) de 14h do dia 07/08 até 23h59 do dia 14/08/2026"
  const ret =
    text.match(
      /RETIRADA DE DISCIPLINA.{0,120}?(\d{2}\/\d{2}(?:\/\d{4})?\s*(?:a|e)\s*\d{2}\/\d{2}\/\d{4})/is,
    ) ||
    text.match(
      /solicita[çc][ãa]o de Retirada de disciplina.{0,120}?dia\s+(\d{2}\/\d{2}(?:\/\d{4})?)\s+at[ée][^\n]{0,80}?(\d{2}\/\d{2}\/\d{4})/is,
    ) ||
    text.match(
      /solicita[çc][ãa]o de Retirada de disciplina.{0,120}?(\d{2}\/\d{2}(?:\/\d{4})?\s*(?:a|e)\s*\d{2}\/\d{2}\/\d{4})/is,
    );

  if (ret) {
    result.periodoRetirada = parseDateRange(ret[1], ret[2], year, "a");
  }

  // 7. Trancamento Parcial de Matrícula
  // Ex (semestre): "TRANCAMENTO PARCIAL DE MATRÍCULA AUTOMÁTICO Estudante Até 09/10/2026"
  // Ex (verão): "Estudante Até 27/01/2027 Trancamento parcial de matrícula"
  const trancParcial =
    text.match(/At[ée]\s+(\d{2}\/\d{2}\/\d{4})\s+Trancamento parcial/i) ||
    text.match(
      /TRANCAMENTO PARCIAL(?: DE\s*\n?\s*MATR[ÍI]CULA)?[^\n]{0,80}?At[ée]\s+(\d{2}\/\d{2}\/\d{4})/i,
    );
  if (trancParcial) {
    result.periodoTrancamentoParcial = {
      limite: brDateToIso(trancParcial[1], year),
      raw: `Até ${trancParcial[1]}`,
    };
  }

  // 8. Trancamento Geral de Matrícula
  // Ex: "TRANCAMENTO GERAL DE MATRÍCULA AUTOMÁTICO Estudante Até 12/11/2026"
  const trancGeral =
    text.match(/At[ée]\s+(\d{2}\/\d{2}\/\d{4})\s+Trancamento geral/i) ||
    text.match(
      /TRANCAMENTO GERAL(?: DE\s*\n?\s*MATR[ÍI]CULA)?[^\n]{0,80}?At[ée]\s+(\d{2}\/\d{2}\/\d{4})/i,
    );
  if (trancGeral) {
    result.periodoTrancamentoGeral = {
      limite: brDateToIso(trancGeral[1], year),
      raw: `Até ${trancGeral[1]}`,
    };
  }

  return result;
}

export class CalendarScraper {
  /**
   * Obtém a lista de links para os PDFs de calendários na página oficial da SAA UnB.
   */
  async fetchCalendarLinks(): Promise<
    Array<{
      text: string;
      url: string;
      year: string;
      period: string;
      type: "ativ" | "mat" | "other";
    }>
  > {
    const res = await fetchWithRetry(SAA_CALENDARIOS_URL, {
      headers: { "User-Agent": USER_AGENT },
    });
    const html = await res.text();

    const linkRegex =
      /<a[^>]+href=["']([^"']+\.pdf[^"']*)["'][^>]*>(.*?)<\/a>/gi;
    const links: Array<{
      text: string;
      url: string;
      year: string;
      period: string;
      type: "ativ" | "mat" | "other";
    }> = [];
    let match: RegExpExecArray | null;

    while ((match = linkRegex.exec(html)) !== null) {
      const url = match[1].trim();
      const rawText = match[2]
        .replace(/<[^>]+>/g, "")
        .replace(/&#8211;/g, "-")
        .trim();

      const semMatch =
        url.match(/(\d{4})_([124])_Calend_(Ati?v|Mat)/i) ||
        rawText.match(/(\d{4})\.([124])/);
      if (semMatch) {
        const year = semMatch[1];
        const period = semMatch[2];
        const type = /mat/i.test(url)
          ? "mat"
          : /ati?v/i.test(url)
            ? "ativ"
            : "other";
        links.push({
          text: rawText,
          url,
          year,
          period,
          type,
        });
      }
    }

    return links;
  }

  /**
   * Executa a extração dos calendários acadêmicos relevantes:
   * semestre atual, o anterior e todos os posteriores disponíveis.
   */
  async scrapeAll(): Promise<ScrapedAcademicCalendar[]> {
    const allLinks = await this.fetchCalendarLinks();
    const current = getCurrentAcademicSemester();
    const minThreshold = getPreviousSemesterThreshold(current);
    const links = allLinks.filter(
      (item) => Number(item.year) * 10 + Number(item.period) >= minThreshold,
    );
    const calendarMap = new Map<string, ScrapedAcademicCalendar>();

    for (const item of links) {
      const key = `${item.year}.${item.period}`;
      try {
        console.log(
          `[CalendarScraper] Baixando PDF para ${key} (${item.type}): ${item.url}`,
        );
        const res = await fetchWithRetry(item.url, {
          headers: { "User-Agent": USER_AGENT },
        });
        const buf = await res.arrayBuffer();
        const text = await extractPdfText(new Uint8Array(buf));
        const parsed = parseCalendarText(
          text,
          item.year,
          item.period,
          item.url,
        );

        const existing = calendarMap.get(key) || {
          semester: key,
          year: item.year,
          period: item.period,
          label: `${item.year} • ${item.period}º semestre`,
          isCurrent:
            Number(item.year) === current.year &&
            Number(item.period) === current.period,
          updatedAt: new Date().toISOString(),
        };

        // Mescla propriedades não vazias (calendário de matrícula complementa o de atividades)
        const merged: ScrapedAcademicCalendar = {
          ...existing,
          ...Object.fromEntries(
            Object.entries(parsed).filter(([, v]) => v !== undefined),
          ),
        };

        calendarMap.set(key, merged);
      } catch (err) {
        console.warn(`[CalendarScraper] Falha ao processar ${item.url}:`, err);
      }
    }

    return Array.from(calendarMap.values()).sort((a, b) =>
      b.semester.localeCompare(a.semester),
    );
  }
}

/**
 * Ponto de entrada CLI para o scraper de calendários.
 */
export async function main() {
  const args = process.argv.slice(2);
  let outDir = path.resolve("public", "data");

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--out-dir" && args[i + 1]) {
      outDir = path.resolve(args[i + 1]);
      i++;
    }
  }

  console.log(
    `[CalendarScraper] Iniciando coleta de calendários acadêmicos da SAA UnB...`,
  );
  console.log(`[CalendarScraper] Diretório de saída: ${outDir}`);

  await fs.mkdir(outDir, { recursive: true });

  const scraper = new CalendarScraper();
  let calendars: ScrapedAcademicCalendar[] = [];

  try {
    calendars = await scraper.scrapeAll();
    console.log(
      `[CalendarScraper] ${calendars.length} calendários coletados com sucesso.`,
    );
  } catch (err) {
    console.warn(
      `[CalendarScraper] Falha ao raspar calendário ao vivo: ${err}. Usando fallback local.`,
    );
    // Se falhar a rede (ex.: sandbox), preserva ou lê o arquivo public/data/calendars.json existente
    try {
      const fallbackPath = path.resolve("public", "data", "calendars.json");
      const content = await fs.readFile(fallbackPath, "utf-8");
      calendars = JSON.parse(content);
    } catch {}
  }

  if (calendars.length === 0) {
    calendars = [
      {
        semester: "2026.2",
        year: "2026",
        period: "2",
        label: "2026 • 2º semestre",
        isCurrent: true,
        periodoLetivo: {
          inicio: "2026-07-22",
          fim: "2026-12-19",
          raw: "22/07/2026 a 19/12/2026",
        },
        periodoAulas: {
          inicio: "2026-08-10",
          fim: "2026-12-14",
          raw: "10/08/2026 a 14/12/2026",
        },
        periodoMatricula: {
          inicio: "2026-07-27",
          fim: "2026-07-29",
          raw: "27/07 a 29/07/2026",
        },
        periodoRematricula: {
          inicio: "2026-08-03",
          fim: "2026-08-04",
          raw: "03/08 e 04/08/2026",
        },
        periodoMatriculaExtraordinaria: {
          inicio: "2026-08-07",
          fim: "2026-08-14",
          raw: "07/08 a 14/08/2026",
        },
        periodoRetirada: {
          inicio: "2026-08-07",
          fim: "2026-08-14",
          raw: "07/08 a 14/08/2026",
        },
        periodoTrancamentoParcial: {
          limite: "2026-10-09",
          raw: "Até 09/10/2026",
        },
        periodoTrancamentoGeral: {
          limite: "2026-11-12",
          raw: "Até 12/11/2026",
        },
        pdfUrl:
          "https://saa.unb.br/wp-content/uploads/2026/10/2026_2_Calend_Ativ_Grad_02_10_2026.pdf",
        updatedAt: new Date().toISOString(),
      },
    ];
  }

  const outPath = path.join(outDir, "calendars.json");
  await fs.writeFile(outPath, JSON.stringify(calendars, null, 2), "utf-8");
  console.log(
    `[CalendarScraper] Salvo: ${outPath} (${calendars.length} calendários)`,
  );

  // Sincroniza cópia para public/data/
  const publicDataDir = path.resolve("public", "data");
  if (path.resolve(outDir) !== publicDataDir) {
    try {
      await fs.mkdir(publicDataDir, { recursive: true });
      await fs.copyFile(outPath, path.join(publicDataDir, "calendars.json"));
      console.log(`[CalendarScraper] Sincronizado para ${publicDataDir}`);
    } catch {}
  }
}

if (process.argv[1] && process.argv[1].endsWith("calendar-scraper.ts")) {
  main().catch((err) => {
    console.error("[CalendarScraper] Falha fatal:", err);
    process.exit(1);
  });
}
