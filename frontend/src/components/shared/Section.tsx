import React from 'react';

interface SectionProps {
  title: string;
  description?: string;
  icon?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * Section wrapper component for dashboard sections.
 * Provides consistent styling and layout for major dashboard areas.
 */
export function Section({ title, description, icon, children }: SectionProps) {
  return (
    <section className="dashboard-section">
      <div className="section-header">
        {icon && <div className="section-icon">{icon}</div>}
        <div className="section-title-container">
          <h2 className="section-title">{title}</h2>
          {description && <p className="section-description">{description}</p>}
        </div>
      </div>
      <div className="section-content">{children}</div>

      <style>{`
        .dashboard-section {
          margin-bottom: 20px;
          padding-bottom: 20px;
          border-bottom: 1px solid #e5e7eb;
        }

        .dashboard-section:last-child {
          border-bottom: none;
          margin-bottom: 0;
          padding-bottom: 0;
        }

        .section-header {
          display: flex;
          align-items: center;
          gap: 10px;
          margin-bottom: 14px;
        }

        .section-icon {
          display: flex;
          align-items: center;
          justify-content: center;
          width: 40px;
          height: 40px;
          background: #F1F5F9;
          border: 1px solid #E2E8F0;
          border-radius: 8px;
          color: #475569;
        }

        .section-icon svg {
          width: 24px;
          height: 24px;
        }

        .section-title-container {
          flex: 1;
        }

        .section-title {
          font-size: 15px;
          font-weight: 600;
          color: #1f2937;
          margin: 0 0 2px 0;
        }

        .section-description {
          font-size: 12px;
          color: #6b7280;
          margin: 0;
        }

        .section-content {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(420px, 1fr));
          gap: 16px;
        }

        @media (min-width: 1600px) {
          .section-content {
            grid-template-columns: repeat(auto-fit, minmax(600px, 1fr));
          }
        }

        @media (max-width: 768px) {
          .section-content {
            grid-template-columns: 1fr;
            gap: 20px;
          }

          .section-title {
            font-size: 20px;
          }

          .section-icon {
            width: 40px;
            height: 40px;
          }

          .section-icon svg {
            width: 20px;
            height: 20px;
          }
        }
      `}</style>
    </section>
  );
}
