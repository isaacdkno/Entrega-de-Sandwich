import { Order, PaymentStatus, ProductionBranch } from "../types";

const PRINT_FRAME_ID = "thermal-ticket-print-frame";

const escapeHtml = (value: string | number | null | undefined): string => {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
};

export const generateTicketPDF = (order: Order) => {
  const factoryText =
    order.originBranch === ProductionBranch.SIN_GLUTEN
      ? "*** SIN GLUTEN ***"
      : order.originBranch;

  let paymentText = "*** FALTA ABONAR ***";
  if (order.paymentStatus === PaymentStatus.PAID) paymentText = "PAGADO TOTAL";
  if (order.paymentStatus === PaymentStatus.PARTIAL) paymentText = "*** CON SEÑA ***";

  const notesText = order.notes?.trim() ? order.notes.trim() : "Ninguna";
  const printedAt = new Date().toLocaleString("es-AR");

  // Impresión HTML directa en iframe oculto:
  // 1. No abre pestañas nuevas (blob:) y es 100% compatible con --kiosk-printing (impresión directa sin diálogo).
  // 2. Evita que el visor PDF de Chrome centre verticalmente una hoja de 200mm en rollo de 297mm (~5.5cm en blanco arriba).
  // 3. Ajustado al área imprimible real de impresoras térmicas POS-80C (~72mm útiles, centrado físico en 68mm).
  const ticketHtml = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <title>Ticket #${escapeHtml(order.id)}</title>
  <style>
    @page {
      size: auto;
      margin: 0mm;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    html, body {
      margin: 0;
      padding: 0;
      width: 68mm;
      background: #ffffff;
      color: #000000;
      font-family: 'Courier New', Courier, monospace;
      font-weight: 700;
      line-height: 1.25;
    }
    .ticket {
      width: 68mm;
      margin: 0;
      padding: 0.5mm 0.5mm 2mm 0.5mm;
    }
    .header {
      text-align: center;
      margin-bottom: 2mm;
    }
    .title {
      font-size: 9.5pt;
      font-weight: 700;
      letter-spacing: -0.2px;
      margin: 0;
      white-space: nowrap;
    }
    .comanda {
      font-size: 12pt;
      font-weight: 700;
      margin: 1mm 0 0 0;
    }
    .divider {
      border: 0;
      border-top: 1.5px solid #000000;
      margin: 2mm 0;
    }
    .section {
      font-size: 9.8pt;
    }
    .row {
      margin: 0.6mm 0;
      word-wrap: break-word;
      overflow-wrap: break-word;
    }
    .gap-top {
      margin-top: 2mm;
    }
    .qty-section {
      font-size: 13.5pt;
      font-weight: 700;
      line-height: 1.3;
    }
    .qty-row {
      margin: 0.5mm 0;
      white-space: pre;
    }
    .status {
      font-size: 10.2pt;
      font-weight: 700;
      margin: 0.5mm 0 1.5mm 0;
      white-space: nowrap;
    }
    .notes-label {
      font-size: 9.8pt;
      font-weight: 700;
      margin: 0;
    }
    .notes-body {
      font-size: 9.5pt;
      font-weight: 400;
      margin: 0.5mm 0 2mm 0;
      word-wrap: break-word;
      overflow-wrap: break-word;
      white-space: pre-wrap;
    }
    .deposit {
      font-size: 11.5pt;
      font-weight: 700;
      margin: 1.5mm 0 3mm 0;
    }
    .location-box {
      border: 2px solid #000000;
      padding: 1.8mm 1mm;
      text-align: center;
      margin: 2mm 0;
    }
    .location-label {
      font-size: 9.5pt;
      font-weight: 700;
      margin: 0;
    }
    .location-value {
      font-size: 22pt;
      font-weight: 700;
      line-height: 1.1;
      margin: 1mm 0 0 0;
      word-wrap: break-word;
    }
    .footer {
      text-align: center;
      font-size: 8.5pt;
      font-weight: 400;
      margin-top: 2mm;
      line-height: 1.3;
    }
  </style>
</head>
<body>
  <div class="ticket">
    <div class="header">
      <p class="title">SISTEMA DE GESTIÓN DE ENTREGAS</p>
      <p class="comanda">Comanda #: ${escapeHtml(order.id)}</p>
    </div>

    <hr class="divider" />

    <div class="section">
      <div class="row">Fecha: ${escapeHtml(order.pickupDate)}</div>
      <div class="row">Hora: ${escapeHtml(order.pickupTime || "--:--")}</div>

      <div class="row gap-top">Cliente: ${escapeHtml(order.customerName)}</div>
      <div class="row">Tel: ${escapeHtml(order.phone)}</div>
      ${order.address ? `<div class="row">Dir: ${escapeHtml(order.address)}</div>` : ""}
      <div class="row">Retira: ${escapeHtml(order.pickupBranch)}</div>
      <div class="row">Fabrica: ${escapeHtml(factoryText)}</div>
    </div>

    <hr class="divider" />

    <div class="qty-section">
      <div class="qty-row">TRIPLES: ${escapeHtml(order.qtyTriples)}</div>
      <div class="qty-row">SIMPLES: ${escapeHtml(order.qtySimples)}</div>
      <div class="qty-row">BULTOS:  ${escapeHtml(order.packageCount || 0)}</div>
    </div>

    <hr class="divider" />

    <div class="status">ESTADO: ${escapeHtml(paymentText)}</div>

    <p class="notes-label">Observaciones:</p>
    <div class="notes-body">${escapeHtml(notesText)}</div>

    <div class="deposit">Seña: $${escapeHtml(order.deposit)}</div>

    <div class="location-box">
      <p class="location-label">UBICACIÓN EN FÁBRICA</p>
      <p class="location-value">${escapeHtml(order.location || "---")}</p>
    </div>

    <div class="footer">
      <div>Gracias por su compra</div>
      <div>${escapeHtml(printedAt)}</div>
    </div>
  </div>
</body>
</html>`;

  const existingFrame = document.getElementById(PRINT_FRAME_ID);
  if (existingFrame) {
    existingFrame.remove();
  }

  const iframe = document.createElement("iframe");
  iframe.id = PRINT_FRAME_ID;
  iframe.setAttribute("aria-hidden", "true");
  Object.assign(iframe.style, {
    position: "fixed",
    right: "0",
    bottom: "0",
    width: "0",
    height: "0",
    border: "0",
    opacity: "0",
    pointerEvents: "none",
  });

  document.body.appendChild(iframe);

  const frameWindow = iframe.contentWindow;
  const frameDoc = iframe.contentDocument || frameWindow?.document;

  if (!frameWindow || !frameDoc) {
    return;
  }

  let printed = false;
  const triggerPrint = () => {
    if (printed) return;
    printed = true;
    try {
      frameWindow.focus();
      frameWindow.print();
    } catch (err) {
      console.error("Error al imprimir el ticket:", err);
    }
  };

  iframe.onload = () => {
    setTimeout(triggerPrint, 25);
  };

  frameDoc.open();
  frameDoc.write(ticketHtml);
  frameDoc.close();

  if (frameDoc.readyState === "complete") {
    setTimeout(triggerPrint, 25);
  }
};
