-- CreateIndex
CREATE UNIQUE INDEX "CrmContact_ownerId_linkedUserId_key" ON "CrmContact"("ownerId", "linkedUserId");

