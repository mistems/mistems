/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

export class ChannelFederationPeer1796799384798 {
	name = 'ChannelFederationPeer1796799384798'

	async up(queryRunner) {
		await queryRunner.query(`CREATE TYPE "public"."channel_federation_peer_source_enum" AS ENUM('auto', 'manual')`);
		await queryRunner.query(`CREATE TABLE "channel_federation_peer" ("id" character varying(32) NOT NULL, "channelId" character varying(32) NOT NULL, "host" character varying(512) NOT NULL, "source" "public"."channel_federation_peer_source_enum" NOT NULL, "lastSeenAt" TIMESTAMP WITH TIME ZONE, "lastPolledAt" TIMESTAMP WITH TIME ZONE, "pollCursor" character varying(256), "remoteChannelId" character varying(256), CONSTRAINT "PK_53c2c3bc6a2736479dfb130e071" PRIMARY KEY ("id"))`);
		await queryRunner.query(`COMMENT ON COLUMN "channel_federation_peer"."host" IS 'The host of the peer server (punycode, lowercase).'`);
		await queryRunner.query(`COMMENT ON COLUMN "channel_federation_peer"."source" IS 'auto: found by collecting a note with the channel hashtag. manual: added by the channel owner or a moderator.'`);
		await queryRunner.query(`COMMENT ON COLUMN "channel_federation_peer"."lastSeenAt" IS 'When a note from this peer was last collected into the channel.'`);
		await queryRunner.query(`COMMENT ON COLUMN "channel_federation_peer"."lastPolledAt" IS 'When the hashtag timeline of this peer was last polled.'`);
		await queryRunner.query(`COMMENT ON COLUMN "channel_federation_peer"."pollCursor" IS 'The ID (on the peer server) of the newest note read by the last poll.'`);
		await queryRunner.query(`COMMENT ON COLUMN "channel_federation_peer"."remoteChannelId" IS 'The ID of the federated channel with the same hashtag on the peer server, confirmed by a lookup.'`);
		await queryRunner.query(`CREATE INDEX "IDX_615ff42d52b8344c58f9660c63" ON "channel_federation_peer" ("channelId") `);
		await queryRunner.query(`CREATE INDEX "IDX_6b2ec5ff08fac5cf6401db0352" ON "channel_federation_peer" ("host") `);
		await queryRunner.query(`CREATE UNIQUE INDEX "IDX_c6c1d64b9b3bcfb92e0a9b9de7" ON "channel_federation_peer" ("channelId", "host") `);
		await queryRunner.query(`ALTER TABLE "channel_federation_peer" ADD CONSTRAINT "FK_615ff42d52b8344c58f9660c63b" FOREIGN KEY ("channelId") REFERENCES "channel"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
	}

	async down(queryRunner) {
		await queryRunner.query(`ALTER TABLE "channel_federation_peer" DROP CONSTRAINT "FK_615ff42d52b8344c58f9660c63b"`);
		await queryRunner.query(`DROP INDEX "public"."IDX_c6c1d64b9b3bcfb92e0a9b9de7"`);
		await queryRunner.query(`DROP INDEX "public"."IDX_6b2ec5ff08fac5cf6401db0352"`);
		await queryRunner.query(`DROP INDEX "public"."IDX_615ff42d52b8344c58f9660c63"`);
		await queryRunner.query(`DROP TABLE "channel_federation_peer"`);
		await queryRunner.query(`DROP TYPE "public"."channel_federation_peer_source_enum"`);
	}
}
