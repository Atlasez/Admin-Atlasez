import { describe, expect, it } from "vitest";
import {
  HOME_PROTOTYPE_AREAS,
  HOME_PROTOTYPE_PROJECTS,
} from "../../src/lib/admin-home-prototype-data";

describe("ADMIN Home prototype hierarchy data", () => {
  it("groups every existing project under one sample area", () => {
    const groupedProjectIds = HOME_PROTOTYPE_AREAS.flatMap(
      (area) => area.projectIds,
    );
    const projectIds = HOME_PROTOTYPE_PROJECTS.map((project) => project.id);

    expect([...groupedProjectIds].sort()).toEqual([...projectIds].sort());
    expect(new Set(groupedProjectIds).size).toBe(groupedProjectIds.length);
    for (const project of HOME_PROTOTYPE_PROJECTS) {
      expect(
        HOME_PROTOTYPE_AREAS.some((area) => area.id === project.areaId),
      ).toBe(true);
      expect(
        HOME_PROTOTYPE_AREAS.find((area) => area.id === project.areaId)
          ?.projectIds,
      ).toContain(project.id);
    }
  });

  it("provides drilldown records and links only to existing ADMIN paths", () => {
    for (const project of HOME_PROTOTYPE_PROJECTS) {
      expect(project.tasks.length).toBeGreaterThanOrEqual(3);
      expect(project.events.length).toBeGreaterThanOrEqual(2);
      expect(project.members.length).toBeGreaterThanOrEqual(2);

      const links = [
        project.projectHref,
        project.taskHref,
        project.calendarHref,
        project.managementHref,
        ...project.tasks.map((task) => task.href),
        ...project.events.map((event) => event.href),
      ];
      expect(links.every((href) => href.startsWith("/admin/"))).toBe(true);
      expect(new Set(project.tasks.map((task) => task.id)).size).toBe(
        project.tasks.length,
      );
      expect(new Set(project.events.map((event) => event.id)).size).toBe(
        project.events.length,
      );
    }
  });

  it("assigns a genre to every collapsible tab record", () => {
    for (const project of HOME_PROTOTYPE_PROJECTS) {
      for (const record of [
        ...project.tasks,
        ...project.events,
        ...project.members,
      ]) {
        expect(record.genre.trim()).not.toBe("");
      }
    }

    expect(
      new Set(HOME_PROTOTYPE_PROJECTS[0]?.tasks.map((task) => task.genre)).size,
    ).toBeGreaterThan(1);
  });
});
