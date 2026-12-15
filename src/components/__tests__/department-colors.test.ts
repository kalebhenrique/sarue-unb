import { describe, expect, it } from "vitest";
import {
  assignDepartmentColors,
  departmentPrefix,
} from "../my-course/department-colors";

describe("departmentPrefix", () => {
  it("extrai as letras iniciais do código", () => {
    expect(departmentPrefix("CIC0205")).toBe("CIC");
    expect(departmentPrefix("mat0027")).toBe("MAT");
    expect(departmentPrefix(" FGA0001 ")).toBe("FGA");
  });

  it("usa fallback defensivo sem letras iniciais", () => {
    expect(departmentPrefix("1234")).toBe("12");
    expect(departmentPrefix("")).toBe("");
  });
});

describe("assignDepartmentColors", () => {
  it("é determinística para o mesmo conjunto de prefixos", () => {
    const a = assignDepartmentColors(["CIC", "MAT", "IFD"]);
    const b = assignDepartmentColors(["MAT", "IFD", "CIC"]);
    expect([...a.entries()]).toEqual([...b.entries()]);
  });

  it("distribui em ordem alfabética de prefixo", () => {
    const map = assignDepartmentColors(["EST", "ADM", "CIC"]);
    const keys = [...map.keys()];
    expect(keys).toEqual(["ADM", "CIC", "EST"]);
    expect(map.get("ADM")).not.toEqual(map.get("CIC"));
  });

  it("departamentos presentes recebem estilo com adesivo e aresta", () => {
    const map = assignDepartmentColors(["CIC", "MAT"]);
    for (const entry of map.values()) {
      expect(entry.sticker).toBeTruthy();
      expect(entry.edge).toBeTruthy();
      expect(entry.name).toBeTruthy();
      expect(entry.meta).toBeTruthy();
      expect(entry.icon).toBeTruthy();
    }
    expect(map.get("CIC")).not.toBe(map.get("MAT"));
  });

  it("códigos do mesmo departamento compartilham o mesmo estilo", () => {
    const map = assignDepartmentColors(["MAT", "CIC"]);
    expect(map.get("MAT")).not.toBe(map.get("CIC"));
    expect(map.get("MAT")).toBe(map.get("MAT"));
  });

  it("com mais departamentos que cores, cicla a paleta sem falhar", () => {
    const many = Array.from({ length: 30 }, (_, i) => `D${String(i).padStart(2, "0")}`);
    const map = assignDepartmentColors(many);
    expect(map.size).toBe(30);
  });
});
