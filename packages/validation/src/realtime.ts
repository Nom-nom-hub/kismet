import { z } from 'zod';
import { usernameSchema, uuidSchema } from './primitives.js';

/**
 * Payload schemas for 1:1 call signaling. Every Socket.IO signaling payload is parsed with
 * these schemas before any database or authorization work happens.
 */
const sdpSchema = (type: 'offer' | 'answer') =>
  z.object({
    type: z.literal(type),
    sdp: z.string().min(1).max(20_000),
  });

export const callInviteInputSchema = z.object({ calleeUsername: usernameSchema });
export const callIdInputSchema = z.object({ callId: uuidSchema });
export const callOfferInputSchema = z.object({ callId: uuidSchema, sdp: sdpSchema('offer') });
export const callAnswerInputSchema = z.object({ callId: uuidSchema, sdp: sdpSchema('answer') });

export const iceCandidateSchema = z.object({
  candidate: z.string().min(1).max(4_096),
  sdpMid: z.string().max(64).nullish(),
  sdpMLineIndex: z.number().int().min(0).max(256).nullish(),
  usernameFragment: z.string().max(256).nullish(),
});
export const callIceInputSchema = z.object({ callId: uuidSchema, candidate: iceCandidateSchema });

export type CallInviteInput = z.infer<typeof callInviteInputSchema>;
export type CallIdInput = z.infer<typeof callIdInputSchema>;
export type CallOfferInput = z.infer<typeof callOfferInputSchema>;
export type CallAnswerInput = z.infer<typeof callAnswerInputSchema>;
export type CallIceInput = z.infer<typeof callIceInputSchema>;
export type IceCandidateInput = z.infer<typeof iceCandidateSchema>;
