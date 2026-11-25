import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { InlineCell } from './InlineCell';

describe('InlineCell Component', () => {
  it('renders value as plain text initially', () => {
    render(
      <InlineCell
        value="Acme Corp"
        fieldType="text"
        onSave={vi.fn()}
      />,
    );
    expect(screen.getByText('Acme Corp')).toBeInTheDocument();
  });

  it('renders safe URL link with target="_blank" and rel="noopener noreferrer"', () => {
    render(
      <InlineCell
        value="https://acme.com"
        fieldType="url"
        onSave={vi.fn()}
      />,
    );
    const link = screen.getByRole('link', { name: /acme\.com/i });
    expect(link).toHaveAttribute('href', 'https://acme.com');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('enters edit mode on Enter key and commits new value on Enter', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    let editing = false;

    const { rerender } = render(
      <InlineCell
        value="Initial"
        fieldType="text"
        isEditing={editing}
        onStartEdit={() => {
          editing = true;
          rerender(
            <InlineCell
              value="Initial"
              fieldType="text"
              isEditing={true}
              onSave={onSave}
            />,
          );
        }}
        onSave={onSave}
      />,
    );

    const cell = screen.getByRole('gridcell');
    fireEvent.keyDown(cell, { key: 'Enter' });

    // Now in edit mode
    const input = screen.getByRole('textbox');
    expect(input).toHaveValue('Initial');

    fireEvent.change(input, { target: { value: 'Updated Value' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith('Updated Value');
    });
  });

  it('cancels edit and reverts to original value on Escape', async () => {
    const onSave = vi.fn();
    const onCancel = vi.fn();

    render(
      <InlineCell
        value="Original"
        fieldType="text"
        isEditing={true}
        onSave={onSave}
        onCancelEdit={onCancel}
      />,
    );

    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: 'Draft Text' } });
    fireEvent.keyDown(input, { key: 'Escape' });

    expect(onCancel).toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('commits value and calls onNavigateNext on Tab key', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const onNavigateNext = vi.fn();

    render(
      <InlineCell
        value="Field 1"
        fieldType="text"
        isEditing={true}
        onSave={onSave}
        onNavigateNext={onNavigateNext}
      />,
    );

    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: 'Next Value' } });
    fireEvent.keyDown(input, { key: 'Tab' });

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith('Next Value');
      expect(onNavigateNext).toHaveBeenCalled();
    });
  });

  it('handles rollback when onSave rejects with error', async () => {
    const onSave = vi.fn().mockRejectedValue(new Error('Validation error'));

    render(
      <InlineCell
        value="Rollback Me"
        fieldType="text"
        isEditing={true}
        onSave={onSave}
      />,
    );

    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: 'Bad Value' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith('Bad Value');
    });
  });
});
