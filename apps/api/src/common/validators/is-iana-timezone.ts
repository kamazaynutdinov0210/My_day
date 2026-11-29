import { registerDecorator, ValidationOptions, ValidationArguments } from 'class-validator';
import { isValidIanaTimezone } from '@my-day/types';

/** Validate that a string is a valid IANA timezone identifier. */
export function IsIanaTimezone(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: 'isIanaTimezone',
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: {
        validate(value: unknown) {
          return typeof value === 'string' && isValidIanaTimezone(value);
        },
        defaultMessage(args: ValidationArguments) {
          return `${args.property} must be a valid IANA timezone identifier`;
        },
      },
    });
  };
}