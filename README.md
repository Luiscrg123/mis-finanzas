# Mis Finanzas

Web estática para llevar el control de ingresos, gastos por categoría y gastos fijos. Moneda: soles (PEN).

## Privacidad

Este repositorio solo contiene **código**. Ningún dato financiero vive aquí.

- Los movimientos se guardan en el `localStorage` del navegador donde usas la app. No hay servidor, ni base de datos, ni analítica.
- El respaldo se exporta como archivo cifrado (AES-GCM 256, clave derivada con PBKDF2-SHA256, 250 000 iteraciones). Sin la contraseña no se puede leer.
- La página lleva `noindex` para que los buscadores no la listen.

Aunque el repo sea público (necesario para GitHub Pages en cuentas gratuitas), lo único visible es el código.

## Funciones

- Resumen mensual: ingresos, gastos, balance y tasa de ahorro.
- Gastos fijos vs. variables y fijos pendientes de pago.
- Gráfico de gastos por categoría y tendencia de los últimos 6 meses.
- Gastos fijos recurrentes con día de pago y botón "Marcar pagado".
- Exportar a CSV (abre en Excel) y respaldo cifrado para pasar datos entre equipos.

## Publicar en GitHub Pages

Settings → Pages → Source: *Deploy from a branch* → Branch `main`, carpeta `/ (root)` → Save.

## Uso local

Abre `index.html` en el navegador. No necesita instalación ni build.
