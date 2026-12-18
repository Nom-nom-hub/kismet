import type {
  CreateRoomInput,
  CreateRoomInviteInput,
  RoomJoinRequestInput,
  RoomListQuery,
  RoomMessageInput,
  RoomModerationInput,
  UpdateRoomInput,
  roomBanSchema,
} from '@kismet/validation';
import type { z } from 'zod';

export type {
  CreateRoomInput,
  CreateRoomInviteInput,
  RoomJoinRequestInput,
  RoomListQuery,
  RoomMessageInput,
  RoomModerationInput,
  UpdateRoomInput,
};
export type RoomBanSchemaInput = z.infer<typeof roomBanSchema>;
