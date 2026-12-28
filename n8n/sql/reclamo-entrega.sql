-- La reserva y la foto pertenecen al cambio de estado, no al viaje actual.
SELECT V.Id AS id, V.Direccion AS domicilio, P.Nombre AS poligono,
       H.Id AS evento, H.Foto AS foto, R.IdMotoboy AS driverId,
       CONVERT(char(10), DATEADD(hour,-6,H.Fecha),103) + ' ' +
       CONVERT(char(5), DATEADD(hour,-6,H.Fecha),108) AS fecha
FROM dbo.Viaje V
JOIN dbo.Usuario U ON U.Id=V.IdUsuario AND U.IdLocalidad=9
LEFT JOIN dbo.Poligono P ON P.Id=V.IdPoligono
OUTER APPLY (
    SELECT TOP (1) HV.Id, HV.Fecha, HV.Foto, HV.IdReserva
    FROM dbo.HistorialViaje HV
    WHERE HV.IdViaje=V.Id AND HV.IdEstado=13 AND HV.Propiedad='IdEstado'
    ORDER BY HV.Fecha DESC, HV.Id DESC
) H
LEFT JOIN dbo.ReservaxMotoboy R ON R.Id=H.IdReserva
WHERE V.Id={{ Number($json.id) }};
