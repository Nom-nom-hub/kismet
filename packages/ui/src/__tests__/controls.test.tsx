import { createRef } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  Avatar,
  Badge,
  Button,
  Input,
  Panel,
  PresenceDot,
  Select,
  Textarea,
  initialsFromName,
} from '../index';

describe('Button', () => {
  it('renders variants, fires onClick and forwards refs', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    const ref = createRef<HTMLButtonElement>();
    render(
      <Button ref={ref} variant="secondary" size="lg" onClick={onClick}>
        Save changes
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Save changes' });
    expect(button).toHaveAttribute('type', 'button');
    expect(button.className).toContain('bg-ink-700');
    await user.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(ref.current).toBe(button);
  });

  it('disables itself and marks aria-busy while loading', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <Button loading onClick={onClick}>
        Join room
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Join room' });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');
    await user.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });
});

describe('Input, Textarea and Select', () => {
  it('links label, hint and error with accessible ids', () => {
    render(
      <Input
        label="Username"
        hint="Lowercase only"
        error="Already taken"
        value="mira"
        onChange={() => undefined}
      />,
    );
    const input = screen.getByLabelText('Username');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription('Already taken');
    expect(input).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Already taken');
  });

  it('shows the hint when there is no error and accepts typing', async () => {
    const user = userEvent.setup();
    render(<Input label="Display name" hint="Shown on your profile" />);
    const input = screen.getByLabelText('Display name');
    expect(input).toHaveAccessibleDescription('Shown on your profile');
    await user.type(input, 'Mira');
    expect(input).toHaveValue('Mira');
  });

  it('supports textarea and select with labels', async () => {
    const user = userEvent.setup();
    render(
      <>
        <Textarea label="Bio" />
        <Select label="Visibility" defaultValue="members">
          <option value="public">Public</option>
          <option value="members">Members</option>
          <option value="private">Only me</option>
        </Select>
      </>,
    );
    await user.type(screen.getByLabelText('Bio'), 'Hello');
    expect(screen.getByLabelText('Bio')).toHaveValue('Hello');
    await user.selectOptions(screen.getByLabelText('Visibility'), 'private');
    expect(screen.getByLabelText('Visibility')).toHaveValue('private');
  });
});

describe('Badge, PresenceDot, Avatar and Panel', () => {
  it('renders badges, presence and a composed panel', () => {
    render(
      <Panel>
        <Badge tone="tide">New</Badge>
        <PresenceDot status="online" withLabel />
        <PresenceDot status="busy" />
      </Panel>,
    );
    expect(screen.getByText('New')).toBeInTheDocument();
    expect(screen.getByText('Online')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Presence: Do not disturb' })).toBeInTheDocument();
  });

  it('derives initials and renders an image when a source exists', () => {
    expect(initialsFromName('Mira Lane')).toBe('ML');
    expect(initialsFromName('  kai  ')).toBe('K');
    expect(initialsFromName('')).toBe('?');

    const { rerender } = render(<Avatar name="Mira Lane" />);
    expect(screen.getByRole('img', { name: 'Mira Lane' })).toHaveTextContent('ML');

    rerender(<Avatar name="Mira Lane" src="https://cdn.example/mira.jpg" />);
    expect(screen.getByRole('img', { name: 'Mira Lane' })).toHaveAttribute(
      'src',
      'https://cdn.example/mira.jpg',
    );
  });
});
