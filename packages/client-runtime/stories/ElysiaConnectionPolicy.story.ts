import { EnvironmentId } from "@elysiatools/contracts/baseSchemas";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Cause from "effect/Cause";
import * as Option from "effect/Option";
import * as Exit from "effect/Exit";
import * as SubscriptionRef from "effect/SubscriptionRef";
import {
  BearerConnectionCredential,
  BearerConnectionProfile,
  BearerConnectionRegistration,
  PrimaryConnectionRegistration,
} from "../src/connection/catalog.ts";
import {
  BearerConnectionTarget,
  PrimaryConnectionTarget,
  RelayConnectionTarget,
  SshConnectionTarget,
} from "../src/connection/model.ts";
import * as Story from "../testkit/story/Story.ts";

function remoteRegistration() {
  const environmentId = EnvironmentId.make("remote-policy-test");
  const connectionId = "remote-policy-connection";
  return new BearerConnectionRegistration({
    target: new BearerConnectionTarget({ environmentId, connectionId, label: "Dormant machine" }),
    profile: new BearerConnectionProfile({
      environmentId,
      connectionId,
      label: "Dormant machine",
      httpBaseUrl: "https://remote.example.test/",
      wsBaseUrl: "wss://remote.example.test/",
    }),
    credential: new BearerConnectionCredential({ token: "fixture-token" }),
  });
}

describe("Elysia connection policy", () => {
  it.effect("blocks direct, relay and SSH authorization, including the update-only path", () => {
    const remote = remoteRegistration();
    return Story.make({ name: "elysia-remote-authorization-rejected" })(
      Story.do("reject each remote route before authorization", (state) =>
        Effect.gen(function* () {
          for (const target of [
            remote.target,
            new RelayConnectionTarget({
              environmentId: remote.target.environmentId,
              label: "Relay",
            }),
            new SshConnectionTarget({
              environmentId: remote.target.environmentId,
              connectionId: "ssh-policy",
              label: "SSH",
            }),
          ]) {
            const entry = { target, profile: Option.none(), enabled: true };
            for (const operation of [
              state.resolver().prepare(entry).pipe(Effect.asVoid),
              state.resolver().prepareForUpdate(entry).pipe(Effect.asVoid),
            ]) {
              const error = yield* Effect.flip(operation);
              expect(error).toMatchObject({
                _tag: "ConnectionBlockedError",
                reason: "unsupported",
              });
            }
          }
        }),
      ),
    );
  });

  it.effect(
    "keeps saved remote records dormant without reading credentials or deleting history",
    () => {
      const remote = remoteRegistration();
      return Story.make({
        name: "elysia-dormant-remote-records",
        seedStorage(storage) {
          storage.targetsByEnv.set(remote.target.environmentId, [remote.target]);
          storage.profiles.set(remote.target.connectionId, remote.profile);
          storage.credentials.set(remote.target.connectionId, remote.credential);
          storage.beforeProfileGet = () => Effect.die("A dormant profile must not be read");
        },
      })(
        Story.do("verify dormant records stay intact", (state) =>
          Effect.gen(function* () {
            expect((yield* SubscriptionRef.get(state.registry().entries)).size).toBe(0);
            expect(state.storage.targetsByEnv.get(remote.target.environmentId)).toEqual([
              remote.target,
            ]);
            expect(state.storage.profiles.get(remote.target.connectionId)).toEqual(remote.profile);
            expect(state.storage.credentials.get(remote.target.connectionId)).toEqual(
              remote.credential,
            );
            expect(state.storage.ownedDataCleared).toEqual([]);
          }),
        ),
      );
    },
  );

  it.effect("rejects remote registration before storing credentials or opening a socket", () => {
    const remote = remoteRegistration();
    const host = Story.Host.define(remote.target.environmentId, {
      httpBaseUrl: remote.profile.httpBaseUrl,
    });
    return Story.make({ name: "elysia-remote-registration-rejected", hosts: [host] })(
      Story.do("reject remote registration without side effects", (state) =>
        Effect.gen(function* () {
          const result = yield* Effect.exit(state.registry().register(remote));
          expect(Exit.isFailure(result)).toBe(true);
          if (Exit.isFailure(result))
            expect(Cause.squash(result.cause)).toMatchObject({
              _tag: "ConnectionBlockedError",
              reason: "unsupported",
            });
          expect((yield* SubscriptionRef.get(state.registry().entries)).size).toBe(0);
          expect(state.storage.targetsByEnv.size).toBe(0);
          expect(state.storage.profiles.size).toBe(0);
          expect(state.storage.credentials.size).toBe(0);
          expect(state.host(host).sockets).toHaveLength(0);
        }),
      ),
    );
  });

  it.effect("admits only the primary platform registration", () => {
    const remote = remoteRegistration();
    const primary = new PrimaryConnectionRegistration({
      target: new PrimaryConnectionTarget({
        environmentId: EnvironmentId.make("primary-policy-test"),
        label: "This machine",
        httpBaseUrl: "http://127.0.0.1:3773/",
        wsBaseUrl: "ws://127.0.0.1:3773/",
      }),
    });
    const host = Story.Host.define(primary.target.environmentId, {
      httpBaseUrl: primary.target.httpBaseUrl,
    });
    return Story.make({ name: "elysia-primary-platform-registration", hosts: [host] })(
      Story.Client.setPlatformPrimary(host),
      Story.Client.awaitConnected(host, { minGeneration: 1 }),
      Story.do("reconcile mixed platform registrations", (state) =>
        Effect.gen(function* () {
          yield* state.registry().reconcilePlatform([primary, remote]);
          expect([...(yield* SubscriptionRef.get(state.registry().entries)).keys()]).toEqual([
            primary.target.environmentId,
          ]);
          expect(state.storage.credentials.size).toBe(0);
        }),
      ),
    );
  });
});
