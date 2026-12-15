import React from "react";
import { GraduationCap } from "lucide-react";
import { Card, PageContainer, PageHeader, Skeleton } from "@/components/ui";

export const CoursesSkeleton: React.FC = () => (
  <PageContainer>
    <PageHeader icon={GraduationCap} title="Disciplinas" />
    <div
      className="grid grid-cols-1 md:grid-cols-2 gap-4"
      role="status"
      aria-busy="true"
    >
      <span className="sr-only">Carregando disciplinas...</span>
      {[1, 2, 3, 4].map((i) => (
        <Card
          key={i}
          className="bg-paper rounded-lg p-5 shadow-(--neo-card-shadow-sm) md:shadow-(--neo-card-shadow) flex flex-col justify-between space-y-4"
        >
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <Skeleton className="h-5 w-16 rounded-md" />
              <Skeleton className="h-5 w-20 rounded-md" />
            </div>
            <Skeleton className="h-6 w-3/4 rounded-md" />
            <div className="flex gap-3 pt-1">
              <Skeleton className="h-4 w-24 rounded-md" />
              <Skeleton className="h-4 w-20 rounded-md" />
            </div>
          </div>
          <div className="pt-3 border-t-2 border-black/10 flex justify-between items-center">
            <Skeleton className="h-4 w-28 rounded-md" />
            <Skeleton className="h-4 w-16 rounded-md" />
          </div>
        </Card>
      ))}
    </div>
  </PageContainer>
);
