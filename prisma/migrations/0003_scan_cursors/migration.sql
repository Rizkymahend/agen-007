-- CreateTable
CREATE TABLE "scan_cursors" (
    "key" TEXT NOT NULL,
    "sinceId" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "scan_cursors_pkey" PRIMARY KEY ("key")
);

