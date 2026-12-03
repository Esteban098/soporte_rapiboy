-- SLA compacto: un JSON para toda la jornada, sin fotos, domicilios ni historial.
-- IdEstado 12 fue verificado en EstadoViaje: Retirado en camino a destino.
-- La migración 55 conserva el retiro observado al avanzar el estado.
SET NOCOUNT ON;
DECLARE @Dia date = '{{ $json.dia }}';
DECLARE @Hasta date = DATEADD(day, 1, @Dia);
SELECT '{{ $json.sync_id }}' AS SyncId, @Dia AS Dia, (
 SELECT V.Id AS IdViaje, V.IdReserva, V.IdRuta, R.IdMotoboy,
 V.IdMotoboyBalanceado, V.IdEstado, E.NombreCompleto AS NombreEstado,
 CONVERT(varchar(20), V.IdFlex) AS IdFlex,
 COALESCE(NULLIF(LTRIM(RTRIM(CONVERT(varchar(100), V.ReferenciaExterna))), ''), CONVERT(varchar(50), V.Id)) AS TrackingId,
 V.IdUsuario, U.Alias AS Tienda, V.Orden, V.VisitadoMotoboy,
 V.LatitudDestino, V.LongitudDestino, V.Direccion AS Domicilio,
 -- La conexión existente interpreta estas fechas de origen como UTC.
 -- ISO explícito evita conversiones de zona y serialización por fila en n8n.
 CONVERT(varchar(33), V.FechaUltimaVisita, 126) + 'Z' AS FechaVisita,
 CONVERT(varchar(33), V.FechaProgramado, 126) + 'Z' AS FechaProgramado,
 CONVERT(varchar(33), V.FechaProgramadoHasta, 126) + 'Z' AS FechaProgramadoHasta,
 CONVERT(varchar(33), V.FechaCambioEstado, 126) + 'Z' AS FechaCambioEstado,
 CASE WHEN V.IdEstado = 12 THEN CONVERT(varchar(33), V.FechaCambioEstado, 126) + 'Z' END AS FechaRetirado
 FROM dbo.ReservaxMotoboy R WITH (NOLOCK)
 INNER LOOP JOIN dbo.Viaje V WITH (NOLOCK, INDEX(IX_IdReserva_IdModalidad_IdViajeOnDemand_IdLocalidad_Fecha)) ON V.IdReserva = R.Id
 INNER JOIN dbo.Usuario U WITH (NOLOCK) ON U.Id = V.IdUsuario
 LEFT JOIN dbo.EstadoViaje E WITH (NOLOCK) ON E.Id = V.IdEstado
 WHERE R.Fecha >= @Dia AND R.Fecha < @Hasta AND R.Cancelada = 0
 AND U.IdModalidad = 5 AND U.IdLocalidad = 9
 FOR JSON PATH, INCLUDE_NULL_VALUES
) AS Filas;
