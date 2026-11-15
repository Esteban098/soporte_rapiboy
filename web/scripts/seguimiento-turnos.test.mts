import assert from "node:assert/strict";
import { equipoDelTurno, instanteArgentina, siguienteTurno, turnoActual, ventanaTurno, type HorarioSeguimiento } from "../src/lib/seguimiento-turnos";

assert.equal(turnoActual(new Date("2026-11-13T12:59:00Z")),null);
assert.equal(turnoActual(new Date("2026-11-13T13:00:00Z"))?.turno,"manana");
assert.equal(turnoActual(new Date("2026-11-13T20:29:59Z"))?.turno,"manana");
assert.equal(turnoActual(new Date("2026-11-13T20:30:00Z"))?.turno,"tarde");
assert.equal(turnoActual(new Date("2026-11-14T04:59:00Z"))?.fecha,"2026-11-13");
assert.equal(turnoActual(new Date("2026-11-14T05:00:00Z")),null);
assert.equal(turnoActual(new Date("2026-11-15T04:59:00Z"))?.fecha,"2026-11-14");
assert.equal(turnoActual(new Date("2026-11-15T05:00:00Z")),null);
assert.equal(siguienteTurno(new Date("2026-11-15T06:00:00Z")).fecha,"2026-11-16");
assert.equal(ventanaTurno("2026-11-15","manana"),null);
assert.equal(instanteArgentina("2026-11-14T17:30"),"2026-11-14T20:30:00.000Z");
assert.throws(()=>instanteArgentina("2026-02-30T12:00"));
const equipo: HorarioSeguimiento[] = [
  {id:"E",email:"esteban",nombre:"Esteban",seguimiento_turno_semana:"manana",seguimiento_sabado:"manana",seguimiento_rotacion_orden:0},
  ...["Cande","Marianela","Agustin"].map((nombre,i)=>({id:nombre,email:nombre,nombre,seguimiento_turno_semana:(i===0?"manana":"tarde") as "manana"|"tarde",seguimiento_sabado:"rotativo" as const,seguimiento_rotacion_orden:i})),
];
const config={sabado_ancla:"2026-11-14",aviso_minutos:30};
for(const [fecha,nombre] of [["2026-11-14","Cande"],["2026-11-21","Marianela"],["2026-11-28","Agustin"],["2026-12-05","Cande"]])assert.equal(equipoDelTurno(ventanaTurno(fecha,"tarde")!,equipo,config)[0].nombre,nombre);
assert.deepEqual(equipoDelTurno(ventanaTurno("2026-11-14","manana")!,equipo,config).map(p=>p.id),["E"]);
assert.deepEqual(equipoDelTurno(ventanaTurno("2026-11-16","manana")!,equipo,config).map(p=>p.nombre),["Esteban","Cande"]);
console.log("✓ Turnos argentinos, medianoche, domingo, rotación y fecha de revisión");
