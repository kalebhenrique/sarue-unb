import { describe, expect, it } from "vitest";
import type { AcademicCalendar } from "@/core";
import {
  isDecemberRecessCountdown,
  resolveSemesterCountdown,
} from "../dashboard/SemesterOverviewCard";

const cal2026_2: AcademicCalendar = {
  semester: "2026.2",
  year: "2026",
  period: "2",
  label: "2026 • 2º semestre",
  isCurrent: true,
  updatedAt: "2026-12-09T00:00:00.000Z",
  periodoAulas: {
    inicio: "2026-08-10",
    fim: "2026-12-14",
    raw: "10/08/2026 a 14/12/2026",
  },
  periodoLetivo: {
    inicio: "2026-07-22",
    fim: "2026-12-19",
    raw: "22/07/2026 a 19/12/2026",
  },
};

const cal2026_4: AcademicCalendar = {
  semester: "2026.4",
  year: "2026",
  period: "4",
  label: "2026 • 4º semestre",
  isCurrent: false,
  updatedAt: "2026-12-09T00:00:00.000Z",
  periodoAulas: {
    inicio: "2027-01-11",
    fim: "2027-02-17",
    raw: "11/01/2027 a 17/02/2027",
  },
  periodoLetivo: {
    inicio: "2026-12-22",
    fim: "2027-02-22",
    raw: "22/12/2026 a 22/02/2027",
  },
};

describe("SemesterOverviewCard countdown helpers", () => {
  it("conta dias para acabar o semestre enquanto em andamento", () => {
    const info = resolveSemesterCountdown(
      [cal2026_4, cal2026_2],
      cal2026_2,
      "2026-12-18",
    );
    expect(info?.mode).toBe("ending");
    expect(info?.days).toBe(1);
    expect(isDecemberRecessCountdown(info, "2026-12-18")).toBe(false);
  });

  it("conta dias para começar o próximo semestre após o fim e ativa boas festas em dezembro", () => {
    const info = resolveSemesterCountdown(
      [cal2026_4, cal2026_2],
      cal2026_2,
      "2026-12-20",
    );
    expect(info?.mode).toBe("starting");
    expect(info?.days).toBe(22);
    expect(info?.calendar.semester).toBe("2026.4");
    expect(isDecemberRecessCountdown(info, "2026-12-20")).toBe(true);
    expect(isDecemberRecessCountdown(info, "2027-01-05")).toBe(false);
  });
});
