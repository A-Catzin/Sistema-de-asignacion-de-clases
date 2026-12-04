import type { ComponentProps } from "react";
import { ScheduleCuadro, getVisibleCuadroDays, resolveBannerClassroom, resolveCuadroTemplate } from "./schedule-cuadro";
import { ScheduleExportControls } from "./schedule-export-controls";
import { buildScheduleSheet, renderSchedulePrintHtml } from "./schedule-export-layout";

export function ScheduleWithExports(props: ComponentProps<typeof ScheduleCuadro>) {
  const { rows, meta, group, activeDay, contextTitle, contextSubtitle } = props;
  if (!rows.length) return <ScheduleCuadro {...props} />;

  const template = resolveCuadroTemplate(rows, meta);
  const days = getVisibleCuadroDays(rows, meta, group, activeDay);
  if (template.startsWith("escolarizado") && !days.length) return <ScheduleCuadro {...props} />;

  const sheet = buildScheduleSheet({
    rows,
    template,
    bannerTitle: meta?.careerName ?? contextTitle ?? group?.name ?? "Horario académico",
    bannerClassroom: resolveBannerClassroom(template, rows, meta),
    groupName: group?.name,
    cycleName: meta?.cycleName,
    subtitle: contextSubtitle,
    days,
  });

  return (
    <>
      <ScheduleExportControls sheet={sheet} printHtml={renderSchedulePrintHtml(sheet)} />
      <ScheduleCuadro {...props} />
    </>
  );
}
