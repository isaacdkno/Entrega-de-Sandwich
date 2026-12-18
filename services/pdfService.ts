import { jsPDF } from "jspdf";
import { Order, PaymentStatus, ProductionBranch } from "../types";

const PRINT_FRAME_ID = "thermal-ticket-pdf-frame";
let activeBlobUrl: string | null = null;

export const generateTicketPDF = (order: Order) => {
  // Rollo térmico POS-80C: hoja estándar del driver en Windows = 80 x 297 mm.
  // Usar 297 mm de alto evita que el visor PDF de Chrome centre verticalmente
  // un documento de 200 mm dentro de 297 mm (~5 cm en blanco arriba), mientras
  // que el driver POS-80C corta automáticamente debajo de la última línea impresa.
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: [80, 297],
  });

  doc.setFont("courier", "bold");

  // El cabezal térmico útil de las impresoras POS-80C imprime de 0 a ~71.7 mm
  // (con ~6 mm de margen físico izquierdo en el papel de 80 mm).
  // Con margin = 1.5 y width = 65 (x: 1.5..66.5 mm, centro en x = 34 mm),
  // el contenido queda centrado en el rollo físico y sin recortes a la derecha.
  let y = 4.5;
  const margin = 1.5;
  const width = 65;
  const centerX = margin + width / 2; // 34 mm

  // --- CABECERA ---
  doc.setFontSize(10);
  const headerTitle = doc.splitTextToSize("SISTEMA DE GESTIÓN DE ENTREGAS", width);
  doc.text(headerTitle, centerX, y, { align: "center" });
  y += headerTitle.length * 4.5 + 1;

  doc.setFontSize(12);
  doc.text(`Comanda #: ${order.id}`, centerX, y, { align: "center" });
  y += 6.5;

  doc.setLineWidth(0.35);
  doc.line(margin, y, margin + width, y);
  y += 5;

  // --- DATOS CLIENTE ---
  doc.setFontSize(10);

  doc.text(`Fecha: ${order.pickupDate}`, margin, y);
  y += 5;
  doc.text(`Hora: ${order.pickupTime || "--:--"}`, margin, y);
  y += 6.5;

  const splitName = doc.splitTextToSize(`Cliente: ${order.customerName}`, width);
  doc.text(splitName, margin, y);
  y += splitName.length * 5;

  doc.text(`Tel: ${order.phone}`, margin, y);
  y += 5;

  if (order.address) {
    const splitAddress = doc.splitTextToSize(`Dir: ${order.address}`, width);
    doc.text(splitAddress, margin, y);
    y += splitAddress.length * 5;
  }

  doc.text(`Retira: ${order.pickupBranch}`, margin, y);
  y += 5;

  const factoryText =
    order.originBranch === ProductionBranch.SIN_GLUTEN
      ? "*** SIN GLUTEN ***"
      : order.originBranch;
  doc.text(`Fabrica: ${factoryText}`, margin, y);
  y += 5;

  doc.line(margin, y, margin + width, y);
  y += 6;

  // --- DETALLE ---
  doc.setFontSize(14);
  doc.text(`TRIPLES: ${order.qtyTriples}`, margin, y);
  y += 6;
  doc.text(`SIMPLES: ${order.qtySimples}`, margin, y);
  y += 6;
  doc.text(`BULTOS:  ${order.packageCount || 0}`, margin, y);
  y += 7;

  doc.line(margin, y, margin + width, y);
  y += 6;

  // --- ESTADO DE PAGO ---
  doc.setFontSize(10.8);
  let paymentText = "*** FALTA ABONAR ***";
  if (order.paymentStatus === PaymentStatus.PAID) paymentText = "PAGADO TOTAL";
  if (order.paymentStatus === PaymentStatus.PARTIAL) paymentText = "*** CON SEÑA ***";

  doc.text(`ESTADO: ${paymentText}`, margin, y);
  y += 6;

  // --- NOTAS ---
  doc.setFontSize(10);
  doc.text("Observaciones:", margin, y);
  y += 5;

  const notesText = order.notes || "Ninguna";
  const splitNotes = doc.splitTextToSize(notesText, width);
  doc.setFont("courier", "normal");
  doc.text(splitNotes, margin, y);
  y += splitNotes.length * 5 + 3;

  // --- SEÑA ---
  doc.setFont("courier", "bold");
  doc.setFontSize(12);
  doc.text(`Seña: $${order.deposit}`, margin, y);
  y += 6;

  // --- UBICACIÓN (Gigante) ---
  doc.setLineWidth(0.5);
  doc.rect(margin, y, width, 20);

  doc.setFontSize(10);
  doc.text("UBICACIÓN EN FÁBRICA", centerX, y + 5, { align: "center" });

  doc.setFontSize(22);
  doc.text(order.location || "---", centerX, y + 16, { align: "center" });
  y += 25;

  // --- PIE ---
  doc.setFontSize(8.5);
  doc.setFont("courier", "normal");
  doc.text("Gracias por su compra", centerX, y, { align: "center" });
  y += 4;
  doc.text(new Date().toLocaleString("es-AR"), centerX, y, { align: "center" });

  // En celulares los navegadores no cargan visor PDF dentro de iframes ocultos
  const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  if (isMobile) {
    doc.autoPrint();
    const mobileUrl = doc.output("bloburl");
    window.open(mobileUrl, "_blank");
    return;
  }

  // En PC: imprimimos el PDF desde un iframe invisible en la misma pestaña
  // (con dimensiones reales en viewport para que el motor PDF de Chrome cargue a escala 1:1
  // sin el achicamiento de páginas HTML y sin abrir pestañas nuevas).
  if (activeBlobUrl) {
    URL.revokeObjectURL(activeBlobUrl);
    activeBlobUrl = null;
  }
  const existingFrame = document.getElementById(PRINT_FRAME_ID);
  if (existingFrame) {
    existingFrame.remove();
  }

  const pdfBlob = doc.output("blob");
  const pdfUrl = URL.createObjectURL(pdfBlob);
  activeBlobUrl = pdfUrl;

  const iframe = document.createElement("iframe");
  iframe.id = PRINT_FRAME_ID;
  iframe.setAttribute("aria-hidden", "true");
  Object.assign(iframe.style, {
    position: "fixed",
    right: "0",
    bottom: "0",
    width: "300px",
    height: "400px",
    border: "0",
    opacity: "0",
    pointerEvents: "none",
    zIndex: "-1",
  });

  iframe.onload = () => {
    setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch (err) {
        console.error("Error al imprimir PDF en iframe, abriendo respaldo:", err);
        window.open(pdfUrl, "_blank");
      }
    }, 400);
  };

  iframe.src = pdfUrl;
  document.body.appendChild(iframe);
};
