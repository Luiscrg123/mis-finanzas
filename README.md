# Mis Finanzas

Web estática para llevar el control de ingresos, gastos por categoría y gastos fijos. Moneda: soles (PEN).

## Privacidad

Este repositorio solo contiene **código**. Ningún dato financiero vive aquí.

- Con el ingreso de Google activo, los datos viven en la carpeta privada de la app en tu Google Drive (permiso `drive.appdata`, que no deja ver otros archivos). Sin él, se guardan en el `localStorage` del navegador.
- No hay servidor propio, ni base de datos, ni analítica.
- El respaldo se exporta como archivo cifrado (AES-GCM 256, clave derivada con PBKDF2-SHA256, 250 000 iteraciones). Sin la contraseña no se puede leer.
- La página lleva `noindex` para que los buscadores no la listen.

Aunque el repo sea público (necesario para GitHub Pages en cuentas gratuitas), lo único visible es el código.

## Funciones

- Resumen mensual: ingresos, gastos, balance y tasa de ahorro.
- Gastos fijos vs. variables y fijos pendientes de pago.
- Gráfico de gastos por categoría y tendencia de los últimos 6 meses.
- Gastos fijos recurrentes con día de pago y botón "Marcar pagado".
- Ingresos fijos por semana o por mes, con botón "Lo recibí", e ingresos de una sola vez (una venta) que se unen al aviso del banco si llega.
- Por cobrar: quién te debe y cuánto, con pagos parciales. No cuenta como ingreso hasta que te pagan.
- Cuentas: pones el saldo de cada una, tus movimientos lo suben o lo bajan y ves el total. Lo pagado con tarjeta de crédito no baja el saldo hasta que pagas el recibo.
- En qué gasto: gastos hormiga, snacks, salidas a comer, entretenimiento y lo que gastas en tu pareja, con los lugares donde más se repite.
- Deudas: préstamos en cuotas, tarjetas de crédito y lo que te prestó una persona, con lo que falta pagar y cuándo vence.
- Suscripciones: próximos cobros, pruebas por terminar y aviso si una cancelada vuelve a cobrar.
- Exportar a CSV (abre en Excel) y respaldo cifrado para pasar datos entre equipos.

## Ingreso con Google

`nube.js` pide a Google un permiso temporal en el navegador y lee o guarda un solo archivo en tu Drive. La página no contiene datos, y con el público *Personal* Google rechaza cualquier otra cuenta.

- **Activarlo:** crea en Google Cloud un ID de cliente OAuth de tipo *Aplicación web*, con origen autorizado `https://<usuario>.github.io`, habilita la API de Drive y pon el ID en `GOOGLE_CLIENTE`. El ID es público. Al crear el proyecto elige el público *Personal*: Google solo deja entrar a la cuenta que lo creó, sin verificación ni vencimiento a los 7 días. Esa elección no se puede cambiar después.
- **Varios equipos:** cada cambio se une con lo que haya en Drive. Si dos equipos cambian el mismo dato, queda el último en guardar.
- **Sin conexión o con el permiso vencido:** los cambios pendientes quedan cifrados (AES-GCM 256) en el navegador. La clave está en el archivo de Drive, así que sin entrar no se pueden leer.
- **Primer ingreso:** ofrece pasar a Drive lo que el navegador tenía guardado y lo borra de ahí después de comprobar la copia.

## Movimientos desde el correo (opcional)

`correo/Codigo.gs` se instala en tu cuenta de Google Apps Script y lee, con permiso de solo lectura, los avisos del BCP y del BBVA y algunos correos de suscripciones en tu Gmail. La app le pide los movimientos con una clave aleatoria de 256 bits que se genera y guarda en tu navegador. El script devuelve solo fecha, monto, comercio, medio de pago y cuenta (banco y 4 últimos dígitos), y de las suscripciones, servicio, fecha y monto. Los pasos están en la pestaña Respaldo.

- No subas al repo el código con la clave puesta.
- Lo que te envías entre tus propias cuentas no se cuenta como gasto.
- Los yapeos que recibes en el BCP entran como ingreso solo si quien envía está en tu lista (pestaña Ingresos). Los demás se guardan en `state.ajenos`: se ven en Movimientos como "Dinero recibido" y suben el saldo de la cuenta, sin sumar como ingreso. La lista se guarda en tu navegador.
- El BBVA no manda correo cuando recibes un Plin ni cuando compras con tarjeta. Una automatización de Atajos (iOS 27 o superior, disparador *Notificación*) te reenvía el aviso a tu propio Gmail, con el texto de la notificación en el cuerpo:
  - Título contiene `Recibiste` → asunto `Plin recibido`.
  - Título contiene `COMPRA ACEPTADA` → asunto `Compra BBVA`.
  - `Aviso Yape` trae la pantalla de movimientos de Yape: un atajo (toque posterior) toma una captura, extrae el texto y lo manda. Los pagos de Yape a Yape no dejan correo. `leerListaYape()` agrega lo que falta y une lo que ya llegó por correo o se anotó a mano.
  - También lee la pantalla "¡Yapeaste!", que manda sola una automatización de Atajos al abrir Yape (repite captura y texto, y envía solo si dice `Yapeaste`). Si el iPhone no leyó el monto, la app lo pide en Resumen.
  - Y la notificación de Yape al recibir: Mensaje contiene `te envió un pago` → asunto `Aviso Yape`. Si el BCP también manda su correo, la app los une.
  - `Aviso Interbank` y `Aviso Sip` quedan listos para otras apps: su formato se agrega en `interpretarNotificacion()` de `correo.js`, subiendo `LECTOR`, sin volver a pegar el script.
  - El script solo acepta estos correos si salieron de tu misma cuenta.
- Si corriges la categoría de un comercio o de quien te yapea, la app la recuerda.
- Al ampliar lo que lee el script, sube `VERSION` en `Codigo.gs` y `SCRIPT_ACTUAL` en `correo.js`: la app pide actualizarlo y relee desde el inicio sin duplicar.
- Un banco nuevo o un aviso con otro formato requiere agregarlo en `interpretar()`.

Pruebas: `node --test tests/*.test.js`

## Deudas

- **Préstamo en cuotas:** cuota, número de cuotas, cuántas van pagadas y próximo vencimiento.
- **Tarjeta de crédito:** línea, día de cierre, último día de pago y monto del recibo. Al cerrar un ciclo, la app pide el recibo nuevo.
- **Préstamo de una persona:** quién, cuánto y, si la hay, la fecha de pago, que se puede poner, cambiar o quitar después. Acepta pagos parciales. Sin fecha suma al total, pero el plan no le reserva dinero. Los pagos no se unen solos, porque los nombres se repiten.
- **Desde el correo:** el recibo mensual de Sip crea la tarjeta o actualiza su monto y fecha. El aviso de crédito del BCP no trae montos, así que la app solo pide completar los datos. Lo demás se registra a mano.
- **Total:** suma todas las cuotas pendientes y, en las tarjetas, el recibo. Con la línea utilizada incluye también lo comprado después del cierre.
- Cada pago es un solo movimiento. Si llega un aviso del correo que coincide, se une a la deuda en vez de duplicarse.
- Si anotas las compras de una tarjeta una por una, marca esa opción: el pago del recibo deja de sumar como gasto.

### Plan para pagar

`plan.js` cruza el saldo de Cuentas con las deudas, los gastos fijos, las suscripciones y los ingresos previstos hasta fin de mes (o del siguiente, si faltan menos de 10 días). Dice si alcanza en cada fecha, cuánto abonar a la tarjeta sin bajar del mínimo y cuánto se puede gastar por día. Solo aconseja; no crea movimientos.

### Estado de cuenta Sip

`sip.js` lee el PDF mensual de la tarjeta de crédito Sip dentro del navegador, con [pdf.js](https://github.com/mozilla/pdf.js) 6.5.438 (Apache 2.0, copia en `lib/pdfjs`). Con el correo conectado, el script trae el PDF tal como llegó, protegido con tu clave. Con el ingreso de Google activo, la clave se escribe una sola vez y queda en tu Drive privado; sin él, no se guarda.

- Agrega las compras una sola vez, aunque cargues el mismo PDF de nuevo, y pone el recibo en Deudas.
- El pago de un recibo cargado no suma como gasto, porque sus compras ya suman.
- Si los movimientos no suman lo que dice el recibo, no agrega nada.

## Por cobrar

- Una cuenta por persona, en la pestaña Ingresos. Puede deber varias cosas y pagar por partes.
- Cada pago es un solo ingreso. Un yapeo o Plin del correo se descuenta solo si el nombre anotado tiene al menos nombre y apellido, desde el día en que se anotó la deuda y mientras quede saldo.
- Si paga de más, el sobrante cuenta como ingreso pero no queda a favor de deudas futuras.
- Si la persona también tiene un ingreso fijo, su pago va al ingreso fijo, salvo que sea justo lo que debe. Se puede cambiar con "Me pagó" → Descontar.

## Suscripciones

- Une los cobros del mismo servicio con un mes o un año de diferencia y casi el mismo monto. Con un solo cobro queda "Por confirmar".
- El script también lee tres tipos de correo: prueba por terminar (Stripe), renovación automática (GoDaddy) y vencimiento (CapCut). Otro formato se agrega en `interpretarSuscripcion()`.
- Los recibos que manda el servicio (`SERVICIOS` en el script, `leerServicios()` en `correo.js`) entran como gasto sin cuenta: se elige en Cuentas con qué se pagó. Si luego lo avisa el banco, queda uno solo con el monto del banco. Hoy se entiende el formato de Upwork.
- `suscripciones.js` no crea movimientos: solo avisa. Marcar una como cancelada no la cancela en el servicio.
- El total va en soles. Lo que se cobra en otra moneda se convierte con el tipo de cambio del día de [currency-api](https://github.com/fawazahmed0/exchange-api), que se consulta una vez al día sin enviar datos. Si no responde, se usa el último conocido.

## Estado de cuenta del BCP

`bcp.js` lee en el navegador el PDF mensual de la cuenta de ahorros (Cuentas → Cargar estado de cuenta del BCP).

- El estado trae todos los movimientos, así que cada aviso ya guardado se enlaza con su fila (`bancoId`) y solo se agrega lo que falta. Cargarlo dos veces no repite nada.
- Lo que va a tu nombre es un traslado. Lo recibido suma como ingreso solo si es de tu lista de Ingresos.
- Si las filas no suman los totales impresos, no agrega nada.
- El saldo final reemplaza al que pusiste en esa cuenta hasta ese día.

## En qué gasto

- El aviso del banco trae el lugar y el monto, no el producto. `habitos.js` deduce el grupo por el nombre del lugar; en una tienda, lo que cuesta hasta S/ 15 (editable) cuenta como snack y lo demás como mercado, marcado como probable.
- El usuario elige qué etiquetas cuentan como gasto hormiga, sin límite de monto. De inicio: snacks y salir a comer.
- Lo que no reconoce lo pregunta una vez por lugar o persona y lo recuerda. El usuario puede crear sus propios grupos; sus nombres quedan en sus datos, no en el repo.
- No entran gastos fijos, deudas, vivienda, servicios ni publicidad. No cambia la categoría de ningún movimiento.
- Mi pareja suma solo las compras que el usuario marca con ❤️, que siguen sumando también en su etiqueta.

## Publicar en GitHub Pages

Settings → Pages → Source: *Deploy from a branch* → Branch `main`, carpeta `/ (root)` → Save.

Al publicar cambios en `styles.css`, `hora.js`, `nube.js`, `app.js`, `correo.js`, `deudas.js`, `ingresos.js`, `cobrar.js`, `suscripciones.js`, `cuentas.js`, `habitos.js`, `bcp.js` o `sip.js`, sube el número `?v=` en `index.html`. Así el navegador no usa la copia anterior guardada.

## Uso local

Abre `index.html` en el navegador. No necesita instalación ni build.
