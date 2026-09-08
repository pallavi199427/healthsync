from __future__ import annotations

from datetime import datetime
from io import BytesIO

from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import inch
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from ..settings import settings


def generate_invoice_pdf(payment_data: dict, user_data: dict) -> BytesIO:
    """Generate a branded invoice PDF. Returns a seeked-to-zero BytesIO buffer."""
    buffer = BytesIO()
    doc = SimpleDocTemplate(buffer, pagesize=letter)
    elements = []
    styles = getSampleStyleSheet()

    title_style = ParagraphStyle(
        'CustomTitle', parent=styles['Heading1'],
        fontSize=24, textColor=colors.HexColor('#1e293b'), spaceAfter=6,
    )
    elements.append(Paragraph(f"{settings.COMPANY_NAME} - Invoice", title_style))
    elements.append(Spacer(1, 0.2 * inch))

    info_style = ParagraphStyle('Info', parent=styles['Normal'], fontSize=10)
    invoice_date = datetime.now().strftime("%B %d, %Y")
    elements.append(Paragraph(f"<b>Invoice Date:</b> {invoice_date}", info_style))
    elements.append(Paragraph(f"<b>Transaction ID:</b> {payment_data.get('razorpay_payment_id', 'N/A')}", info_style))
    elements.append(Paragraph(f"<b>Order ID:</b> {payment_data.get('razorpay_order_id', 'N/A')}", info_style))
    elements.append(Spacer(1, 0.3 * inch))

    elements.append(Paragraph("<b>Bill To:</b>", styles['Normal']))
    elements.append(Paragraph(f"{user_data.get('name', 'Customer')}", info_style))
    elements.append(Paragraph(f"{user_data.get('email', '')}", info_style))
    elements.append(Spacer(1, 0.3 * inch))

    items_data = [
        ['Description', 'Amount'],
        [
            f"Revival360 Plan - {payment_data.get('plan_name', 'Monthly')}",
            f"₹{payment_data.get('amount_inr', 0)}",
        ],
    ]
    items_table = Table(items_data, colWidths=[4 * inch, 1.5 * inch])
    items_table.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#e2e8f0')),
        ('TEXTCOLOR', (0, 0), (-1, 0), colors.black),
        ('ALIGN', (0, 0), (-1, -1), 'LEFT'),
        ('FONTNAME', (0, 0), (-1, 0), 'Helvetica-Bold'),
        ('FONTSIZE', (0, 0), (-1, 0), 12),
        ('BOTTOMPADDING', (0, 0), (-1, 0), 12),
        ('GRID', (0, 0), (-1, -1), 1, colors.black),
    ]))
    elements.append(items_table)
    elements.append(Spacer(1, 0.2 * inch))

    total_style = ParagraphStyle('Total', parent=styles['Normal'], fontSize=12, alignment='right')
    elements.append(Paragraph(f"<b>Total: ₹{payment_data.get('amount_inr', 0)}</b>", total_style))
    elements.append(Spacer(1, 0.4 * inch))

    footer_style = ParagraphStyle('Footer', parent=styles['Normal'], fontSize=9, textColor=colors.grey)
    elements.append(Paragraph(f"Support: {settings.SUPPORT_EMAIL}", footer_style))

    doc.build(elements)
    buffer.seek(0)
    return buffer
